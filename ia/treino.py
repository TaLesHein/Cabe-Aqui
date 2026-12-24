"""Treina o leitor só com plantas inventadas na hora: nenhuma se repete.
Para rodar: treinar.py.
"""
import argparse
import os
import time

import numpy as np
import torch

from fornecedor import lote, lotes
from gerador import CLASSES
from modelo import Leitor

LADO = 512
PESOS = torch.tensor([1.0, 2.0, 4.0, 4.0])  # porta e janela ocupam pouco da imagem


def acertos(saida, certo, n=4):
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
    a.add_argument('--lote', type=int, default=8)
    a.add_argument('--processos', type=int, default=5)
    a.add_argument('--taxa', type=float, default=2e-3)
    a.add_argument('--semente', type=int, default=1_000_000)
    a.add_argument('--continuar', action='store_true')
    o = a.parse_args()
    os.makedirs(o.pasta, exist_ok=True)
    caminho = os.path.join(o.pasta, 'leitor.pt')
    # na GTX 1650, cudnn.benchmark e channels_last deixam cada passo 5 vezes mais lento (medido)
    m = Leitor().cuda()
    if o.continuar:
        m.load_state_dict(torch.load(caminho, weights_only=True))
    print(f'{sum(p.numel() for p in m.parameters()) / 1e6:.2f} milhões de números', flush=True)
    opt = torch.optim.AdamW(m.parameters(), lr=o.taxa, weight_decay=1e-4)
    pesos = PESOS.cuda()
    prova = [[torch.from_numpy(v) for v in lote(i, 8, LADO)] for i in range(0, 64, 8)]  # nunca entram no treino
    dados = lotes(o.semente, o.lote, LADO, o.processos)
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
                t = sum(acertos(m(x.cuda().float() / 127.5 - 1), y.cuda()) for x, y in prova)
            m.train()
            torch.save(m.state_dict(), caminho)
            notas = ' '.join(f'{c} {100 * float(v[0] / v[1]):.0f}%' for c, v in zip(CLASSES[1:], t[1:]))
            print(f'{(agora - comeco) / 60:5.1f} min  {(passo + 1) * o.lote} plantas  perda {float(soma / n):.3f}  {notas}', flush=True)
            soma, n, ultimo = 0.0, 0, time.time()
            if feito >= 1:
                break
    dados.close()
