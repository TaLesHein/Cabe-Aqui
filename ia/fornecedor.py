"""Desenha plantas em vários processos. Não importa o PyTorch: no Windows cada cópia custaria gigas de memória."""
from collections import deque
from multiprocessing import Pool

import cv2
import numpy as np

import gerador
import moveis


def _preparar():
    cv2.setNumThreads(1)


def lote(inicio, quantas, lado, tarefa='paredes'):
    if tarefa == 'moveis':
        pares = [p for i in range(0, quantas, 2) for p in moveis.exemplos(inicio + i, lado)]
    else:
        pares = [gerador.exemplo(inicio + i, lado) for i in range(quantas)]
    return np.stack([p[0] for p in pares]).transpose(0, 3, 1, 2), np.stack([p[1] for p in pares])


def lotes(inicio, quantas, lado, processos, tarefa='paredes'):
    """Lotes sem fim e sem repetição, sempre com alguns prontos na fila."""
    with Pool(processos, _preparar) as pool:
        fila = deque()
        while True:
            while len(fila) < processos + 2:
                fila.append(pool.apply_async(lote, (inicio, quantas, lado, tarefa)))
                inicio += quantas
            try:
                pronto = fila.popleft().get()
            except (MemoryError, cv2.error):  # computador ocupado: segue com o próximo lote
                continue
            yield pronto
