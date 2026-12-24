"""Mede o leitor em plantas de verdade, que ele nunca viu.

python avaliar.py leitor.pt PASTA   (na pasta: planta.jpg e planta.png, o gabarito)
"""
import glob
import os
import sys

import cv2
import numpy as np
import torch

from gerador import CLASSES, JANELA, PAREDE, PORTA, pintar
from modelo import Leitor

LADO = 512


def quadrar(im, meio):
    """Encolhe para caber em 512 x 512 e completa as sobras com a cor da borda."""
    h, w = im.shape[:2]
    k = LADO / max(h, w)
    im = cv2.resize(im, (round(w * k), round(h * k)), interpolation=meio)
    h, w = im.shape[:2]
    y, x = (LADO - h) // 2, (LADO - w) // 2
    if im.ndim == 2:
        return cv2.copyMakeBorder(im, y, LADO - h - y, x, LADO - w - x, cv2.BORDER_CONSTANT, value=0)
    borda = np.median(np.concatenate([im[0], im[-1], im[:, 0], im[:, -1]]), 0)
    return cv2.copyMakeBorder(im, y, LADO - h - y, x, LADO - w - x, cv2.BORDER_CONSTANT, value=borda.tolist())


def ler(m, im):
    x = torch.from_numpy(im.transpose(2, 0, 1).copy())[None].to(next(m.parameters()).device).float() / 127.5 - 1
    with torch.no_grad():
        return m(x).softmax(1)[0].argmax(0).byte().cpu().numpy()


def achados(certo, lido, tipo):
    """Quantas portas (ou janelas) do gabarito foram achadas e quantas marcas sobraram."""
    folga = np.ones((5, 5), np.uint8)
    n, partes = cv2.connectedComponents((certo == tipo).astype(np.uint8))
    marca = (lido == tipo).astype(np.uint8)
    achou = sum((marca[partes == i] > 0).mean() >= .4 for i in range(1, n))
    q, soltas, info, _ = cv2.connectedComponentsWithStats(marca)
    perto = cv2.dilate((certo == tipo).astype(np.uint8), folga)
    sobra = sum(info[i, 4] >= 40 and not perto[soltas == i].any() for i in range(1, q))
    return achou, n - 1, sobra


def main():
    peso, pasta = sys.argv[1:3]
    m = Leitor()
    m.load_state_dict(torch.load(peso, map_location='cpu', weights_only=True))
    m.eval()
    for f in sorted(glob.glob(os.path.join(pasta, '[0-9]*.jpg'))):
        im = quadrar(cv2.imread(f), cv2.INTER_AREA)
        certo = quadrar(cv2.imread(f[:-4] + '.png', cv2.IMREAD_GRAYSCALE), cv2.INTER_NEAREST)
        lido = ler(m, im)
        # parede: tolera 2 pontos de diferença na borda, que é a precisão do gabarito feito à mão
        k = np.ones((5, 5), np.uint8)
        c, l = (certo == PAREDE).astype(np.uint8), (lido == PAREDE).astype(np.uint8)
        achou = (c & cv2.dilate(l, k)).sum() / c.sum()
        certa = (l & cv2.dilate(c, k)).sum() / max(1, l.sum())
        p, j = achados(certo, lido, PORTA), achados(certo, lido, JANELA)
        print(f'{os.path.basename(f)}  parede: achou {100 * achou:.0f}%, acertou {100 * certa:.0f}%  '
              f'portas {p[0]} de {p[1]} (+{p[2]} falsas)  janelas {j[0]} de {j[1]} (+{j[2]} falsas)')
        cv2.imwrite(os.path.join(pasta, 'lida-' + os.path.basename(f)), np.hstack([im, pintar(im, lido)]))


if __name__ == '__main__':
    main()
