"""Treina o leitor só com plantas inventadas na hora: nenhuma se repete.
Duas tarefas: "paredes" (paredes, portas e janelas) e "moveis". Para rodar: treinar.py.
"""
import argparse
import os
import time

import numpy as np
import torch

from fornecedor import lote, lotes
from gerador import CLASSES
from modelo import Leitor
from moveis import MOVEIS

# nomes das classes, lado da imagem, imagens por passo e peso de cada classe: porta e janela ocupam pouco da imagem
TAREFAS = {
    'paredes': (CLASSES, 768, 4, [1.0, 2.0, 4.0, 4.0]),
    'moveis': (MOVEIS, 512, 6, [1.0] + [2.0] * (len(MOVEIS) - 1)),
}


def acertos(saida, certo, n):
    """Para cada classe: quanto do que ela marcou coincide com a resposta (0 a 1)."""
    p = saida.argmax(1)
    return torch.stack([torch.stack([((p == c) & (certo == c)).sum(), ((p == c) | (certo == c)).sum()]) for c in range(n)])


def perda(saida, certo, pesos):
    entropia = torch.nn.functional.cross_entropy(saida, certo, weight=pesos)
    prob = saida.softmax(1)
    alvo = torch.nn.functional.one_hot(certo, saida.shape[1]).permute(0, 3, 1, 2)
    junto = (prob * alvo).sum((0, 2, 3))
    dice = 1 - (2 * junto + 1) / (prob.sum((0, 2, 3)) + alvo.sum((0, 2, 3)) + 1)
    return entropia + dice[1:].mean()


def main():
    a = argparse.ArgumentParser()
    a.add_argument('pasta')
    a.add_argument('--minutos', type=float, default=30)
    a.add_argument('--tarefa', choices=list(TAREFAS), default='paredes')
    a.add_argument('--base', help='começa dos pesos de outro treino, mesmo de outra tarefa')
    a.add_argument('--processos', type=int, default=3)
    a.add_argument('--taxa', type=float, default=2e-3)
    a.add_argument('--semente', type=int, default=1_000_000)
    o = a.parse_args()
    os.makedirs(o.pasta, exist_ok=True)
    caminho = os.path.join(o.pasta, 'leitor.pt')
    # na GTX 1650, cudnn.benchmark e channels_last deixam cada passo 5 vezes mais lento (medido)
    classes, lado, quantas, pesos = TAREFAS[o.tarefa]
    m = Leitor(len(classes)).cuda()
    if o.base:  # o que não tem o mesmo formato é a última camada, que muda com a tarefa
        velhos, novos = torch.load(o.base, weights_only=True), m.state_dict()
        m.load_state_dict({k: velhos[k] if velhos[k].shape == v.shape else v for k, v in novos.items()})
    print(f'{sum(p.numel() for p in m.parameters()) / 1e6:.2f} milhões de números', flush=True)
    opt = torch.optim.AdamW(m.parameters(), lr=o.taxa, weight_decay=1e-4)
    pesos = torch.tensor(pesos).cuda()
    prova = [[torch.from_numpy(v) for v in lote(i, 4, lado, o.tarefa)] for i in range(0, 64, 4)]  # nunca entram no treino
    dados = lotes(o.semente, quantas, lado, o.processos, o.tarefa)
    comeco = ultimo = time.time()
    fim = comeco + o.minutos * 60
    soma, n = 0.0, 0
    for passo, (x, y) in enumerate(dados):
        agora = time.time()
        feito = min(1, (agora - comeco) / (fim - comeco))
        for g in opt.param_groups:  # começa devagar, acelera e termina devagar
            g['lr'] = o.taxa * min(1, (passo + 1) / 200) * (0.02 + 0.98 * (1 + np.cos(np.pi * feito)) / 2)
        x = torch.from_numpy(x).cuda().float() / 127.5 - 1
        p = perda(m(x), torch.from_numpy(y).cuda().long(), pesos)
        opt.zero_grad(set_to_none=True)
        p.backward()
        torch.nn.utils.clip_grad_norm_(m.parameters(), 1)
        opt.step()
        soma, n = soma + p.detach(), n + 1
        if agora - ultimo > 60 or feito >= 1:
            m.eval()
            with torch.no_grad():
                t = sum(acertos(m(x.cuda().float() / 127.5 - 1), y.cuda(), len(classes)) for x, y in prova)
            m.train()
            torch.save(m.state_dict(), caminho)
            notas = ' '.join(f'{c} {100 * float(v[0] / v[1].clamp(min=1)):.0f}%' for c, v in zip(classes[1:], t[1:]))
            print(f'{(agora - comeco) / 60:5.1f} min  {(passo + 1) * quantas} imagens  perda {float(soma / n):.3f}  {notas}', flush=True)
            soma, n, ultimo = 0.0, 0, time.time()
            if feito >= 1:
                break
    dados.close()
