"""Desenha plantas em vários processos. Não importa o PyTorch: no Windows cada cópia custaria gigas de memória."""
from collections import deque
from multiprocessing import Pool

import cv2
import numpy as np

from gerador import exemplo


def _preparar():
    cv2.setNumThreads(1)


def lote(inicio, quantas, lado):
    pares = [exemplo(inicio + i, lado) for i in range(quantas)]
    return np.stack([p[0] for p in pares]).transpose(0, 3, 1, 2), np.stack([p[1] for p in pares])


def lotes(inicio, quantas, lado, processos):
    """Lotes sem fim e sem repetição, sempre com alguns prontos na fila."""
    with Pool(processos, _preparar) as pool:
        fila = deque()
        while True:
            while len(fila) < processos * 2:
                fila.append(pool.apply_async(lote, (inicio, quantas, lado)))
                inicio += quantas
            yield fila.popleft().get()
