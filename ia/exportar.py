"""Prepara uma IA para o navegador: python exportar.py leitor.pt ../src/reader/leitor.onnx [paredes|moveis]

Entra a imagem como o navegador a entrega (quadrada, RGBA, um byte por cor) e sai um número por ponto.
Os pesos são guardados com metade da precisão: o arquivo cai pela metade e a leitura não muda.
"""
import sys

import numpy as np
import onnx
import torch
from onnx import TensorProto, helper, numpy_helper

from modelo import Leitor
from treino import TAREFAS


class ParaNavegador(torch.nn.Module):
    def __init__(self, leitor):
        super().__init__()
        self.leitor = leitor

    def forward(self, rgba):
        # O treino usou a ordem de cores do OpenCV: azul, verde, vermelho.
        cores = rgba.float().permute(0, 3, 1, 2)
        x = torch.cat([cores[:, 2:3], cores[:, 1:2], cores[:, 0:1]], 1) / 127.5 - 1
        return self.leitor(x)[0].argmax(0).to(torch.uint8)


def reduzir(m):
    novos, conversoes = [], []
    for t in m.graph.initializer:
        v = numpy_helper.to_array(t)
        if v.dtype == np.float32 and v.size > 64:
            novos.append(numpy_helper.from_array(v.astype(np.float16), t.name + '_meio'))
            conversoes.append(helper.make_node('Cast', [t.name + '_meio'], [t.name], to=TensorProto.FLOAT))
        else:
            novos.append(t)
    nos = conversoes + list(m.graph.node)
    del m.graph.initializer[:], m.graph.node[:]
    m.graph.initializer.extend(novos)
    m.graph.node.extend(nos)
    return m


def main():
    peso, saida, tarefa = [*sys.argv[1:], 'paredes'][:3]
    classes, lado, *_ = TAREFAS[tarefa]
    leitor = Leitor(len(classes))
    leitor.load_state_dict(torch.load(peso, map_location='cpu', weights_only=True))
    exemplo = torch.zeros(1, lado, lado, 4, dtype=torch.uint8)
    torch.onnx.export(ParaNavegador(leitor).eval(), (exemplo,), saida, input_names=['imagem'], output_names=['mapa'],
                      opset_version=17, dynamo=False)
    m = reduzir(onnx.load(saida))
    onnx.checker.check_model(m)
    onnx.save(m, saida)


if __name__ == '__main__':
    main()
