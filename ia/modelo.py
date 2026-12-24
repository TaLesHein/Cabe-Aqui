"""Uma U-Net pequena: olha a planta e diz, ponto a ponto, se é parede, porta, janela ou nada."""
import torch
from torch import nn

LARGURAS = (16, 32, 64, 96, 128, 160)


def conv(a, b, passo=1, dilata=1):
    return nn.Sequential(nn.Conv2d(a, b, 3, passo, dilata, dilata, bias=False), nn.BatchNorm2d(b), nn.ReLU(inplace=True))


class Bloco(nn.Module):
    def __init__(self, n, dilata=1):
        super().__init__()
        self.a = conv(n, n, dilata=dilata)
        self.b = nn.Sequential(nn.Conv2d(n, n, 3, 1, 1, bias=False), nn.BatchNorm2d(n))

    def forward(self, x):
        return torch.relu(x + self.b(self.a(x)))


class Leitor(nn.Module):
    def __init__(self, classes=4, larguras=LARGURAS):
        super().__init__()
        self.entrada = conv(3, larguras[0])
        self.desce = nn.ModuleList(nn.Sequential(conv(a, b, 2), Bloco(b)) for a, b in zip(larguras, larguras[1:]))
        n = larguras[-1]
        # as dilatações deixam cada ponto enxergar o apartamento todo, e não só o pedaço em volta
        self.meio = nn.Sequential(Bloco(n, 2), Bloco(n, 4), Bloco(n, 1))
        self.junta = nn.ModuleList(conv(a + b, a) for a, b in zip(larguras, larguras[1:]))
        self.saida = nn.Conv2d(larguras[0], classes, 1)

    def forward(self, x):
        passos = [self.entrada(x)]
        for d in self.desce:
            passos.append(d(passos[-1]))
        y = self.meio(passos.pop())
        for j in reversed(self.junta):
            y = nn.functional.interpolate(y, scale_factor=2.0, mode='bilinear', align_corners=False)
            y = j(torch.cat([passos.pop(), y], 1))
        return self.saida(y)
