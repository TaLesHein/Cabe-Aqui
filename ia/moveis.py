"""Mobilia as plantas inventadas como numa planta de imobiliária e marca, ponto a ponto, que móvel é cada um.

A IA dos móveis vê a planta já endireitada e numa escala parecida com a de verdade (perto de 20 mm por ponto),
porque as paredes foram lidas antes. Por isso aqui não há foto torta: só luz, borrão e giros de 90 graus.
"""
import math

import cv2
import numpy as np

import gerador
from gerador import cor, ruido

MOVEIS = ('fundo', 'cama', 'travesseiro', 'criado', 'armario', 'mesa', 'cadeira', 'sofa', 'tv', 'tapete',
          'bancada', 'cuba', 'fogao', 'geladeira', 'lavadora', 'vaso', 'box')
(NADA, CAMA, TRAVESSEIRO, CRIADO, ARMARIO, MESA, CADEIRA, SOFA, TV, TAPETE,
 BANCADA, CUBA, FOGAO, GELADEIRA, LAVADORA, VASO, BOX) = range(17)


class Peca:
    """Um móvel visto de cima, com o fundo (o lado da parede) no alto."""

    def __init__(self, r, larg, prof, marca):
        self.r, self.w, self.h = r, max(3, int(round(larg))), max(3, int(round(prof)))
        self.im = np.zeros((self.h, self.w, 3), np.float32)
        self.a = np.zeros((self.h, self.w), np.uint8)
        self.m = np.zeros((self.h, self.w), np.uint8)
        self.marca = marca
        self.vidro = 1.0  # abaixo de 1, deixa ver o que está embaixo

    def _caixa(self, x0, y0, x1, y1):
        return (int(round(x0 * self.w)), int(round(y0 * self.h)), int(round(x1 * self.w)) - 1, int(round(y1 * self.h)) - 1)

    def _forma(self, x0, y0, x1, y1, raio, oval):
        z = np.zeros((self.h, self.w), np.uint8)
        a, b, c, d = self._caixa(x0, y0, x1, y1)
        c, d = max(a, c), max(b, d)
        if oval:
            cv2.ellipse(z, ((a + c) // 2, (b + d) // 2), (max(1, (c - a) // 2), max(1, (d - b) // 2)), 0, 0, 360, 1, -1)
            return z
        q = int(min(c - a, d - b) * raio)
        if q < 1:
            cv2.rectangle(z, (a, b), (c, d), 1, -1)
            return z
        cv2.rectangle(z, (a + q, b), (c - q, d), 1, -1)
        cv2.rectangle(z, (a, b + q), (c, d - q), 1, -1)
        for x in (a + q, c - q):
            for y in (b + q, d - q):
                cv2.circle(z, (x, y), q, 1, -1)
        return z

    def bloco(self, x0, y0, x1, y1, c, borda=None, raio=0.0, oval=False, marca=None, relevo=0.0):
        """Uma parte do móvel, em frações do tamanho dele. `relevo` clareia de um lado e escurece do outro."""
        z = self._forma(x0, y0, x1, y1, raio, oval) > 0
        self.im[z] = c
        if relevo:
            a, b, u, v = self._caixa(x0, y0, x1, y1)
            y, x = np.nonzero(z)
            t = ((x - a) / max(1, u - a) + (y - b) / max(1, v - b)) - 1
            self.im[z] -= (t * relevo)[:, None]
        if borda is not None:
            cs, _ = cv2.findContours(z.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
            cv2.drawContours(self.im, cs, -1, borda, 1)
        self.a[z] = 1
        if marca != NADA:
            self.m[z] = self.marca if marca is None else marca
        return self

    def linha(self, x0, y0, x1, y1, c, g=1):
        cv2.line(self.im, (int(x0 * (self.w - 1)), int(y0 * (self.h - 1))), (int(x1 * (self.w - 1)), int(y1 * (self.h - 1))), c, g, cv2.LINE_AA)
        return self

    def circulo(self, x, y, raio, c, g=-1):
        cv2.circle(self.im, (int(x * self.w), int(y * self.h)), max(1, int(raio * min(self.w, self.h))), c, g, cv2.LINE_AA)
        return self


# --- cores ---

def madeira(r):
    t = r.uniform(.35, 1.15)
    return tuple(float(min(255, v * t)) for v in (r.uniform(70, 125), r.uniform(115, 160), r.uniform(160, 205)))


def tecido(r):
    if r.random() < .6:
        return cor(r, 90, 245, 10)
    return tuple(float(v) for v in r.uniform(40, 225, 3))


def claro(r):
    return cor(r, 215, 255, 5)


def pedra(r):
    return cor(r, 8, 70, 5) if r.random() < .55 else cor(r, 110, 250, 6)


def traco(r):
    return cor(r, 20, 130, 6)


# --- cada móvel ---

def cama(r, w, d):
    p, t = Peca(r, w, d, CAMA), traco(r)
    casal = w / d > .6
    lencol = claro(r) if r.random() < .75 else tecido(r)
    p.bloco(0, 0, 1, 1, madeira(r) if r.random() < .5 else lencol, t)
    p.bloco(.02, .02, .98, .99, lencol, t if r.random() < .6 else None, .05, relevo=r.uniform(0, 25))
    if r.random() < .85:  # colcha
        y = r.uniform(.28, .5)
        p.bloco(0, y, 1, 1, tecido(r), t, .04, relevo=r.uniform(0, 40))
        if r.random() < .6:
            p.bloco(0, y, 1, y + r.uniform(.04, .12), lencol, t)
        for _ in range(int(r.integers(0, 5))):  # dobras
            x = r.uniform(.1, .9)
            p.linha(x, r.uniform(y, 1), x + r.uniform(-.25, .25), r.uniform(y, 1), cor(r, 120, 230))
        if r.random() < .2:  # costura em quadrados
            c, n = cor(r, 100, 220), int(r.integers(4, 10))
            for i in range(1, n):
                p.linha(i / n, y, i / n, 1, c).linha(0, y + (1 - y) * i / n, 1, y + (1 - y) * i / n, c)
    if r.random() < .5:  # manta de través
        y = r.uniform(.5, .8)
        p.bloco(0, y, 1, y + r.uniform(.1, .28), tecido(r), t if r.random() < .5 else None, relevo=r.uniform(0, 30))
    n = 2 if casal else 1
    for fila in range(2 if r.random() < .35 else 1):
        c, y = (claro(r) if r.random() < .5 else tecido(r)), .03 + fila * r.uniform(.08, .13)
        for i in range(n):
            a, b = i / n + .05, (i + 1) / n - .05
            p.bloco(a, y, b, y + r.uniform(.13, .19), c, t, r.uniform(.1, .4), relevo=r.uniform(5, 40))
    p.m[:int(p.h * .25)] = TRAVESSEIRO
    return p


def criado(r, w, d):
    p, t = Peca(r, w, d, CRIADO), traco(r)
    p.bloco(0, 0, 1, 1, madeira(r) if r.random() < .6 else claro(r), t)
    if r.random() < .8:  # abajur
        p.circulo(.5, .5, r.uniform(.25, .4), claro(r)).circulo(.5, .5, r.uniform(.25, .4), t, 1)
        p.circulo(.5, .5, .1, cor(r, 100, 255))
    return p


def armario(r, w, d):
    p, t = Peca(r, w, d, ARMARIO), traco(r)
    jeito = r.choice(['cabides', 'portas', 'liso'], p=[.62, .28, .1])
    fundo = claro(r) if r.random() < .6 else madeira(r)
    p.bloco(0, 0, 1, 1, fundo, t)
    if r.random() < .5:
        p.bloco(.015, .06, .985, .94, claro(r) if r.random() < .7 else fundo, t)
    if jeito == 'cabides':
        p.linha(.02, .5, .98, .5, t, int(r.integers(1, 3)))
        x, passo, c = 3.0, max(2.5, p.h * r.uniform(.1, .3)), (r.choice([0, 1, 2], p=[.45, .3, .25]))
        c = t if c == 0 else tecido(r) if c == 1 else cor(r, 130, 215, 5)
        while x < p.w - 4:
            j = r.uniform(-.5, .5) * passo * 1.4
            p.linha(x / p.w, r.uniform(.08, .2), (x + j) / p.w, r.uniform(.8, .92), c, int(r.integers(1, 3)))
            x += passo * r.uniform(.5, 1.7)
    elif jeito == 'portas':
        n = max(2, int(p.w / (p.h * r.uniform(.7, 1.3))))
        for i in range(1, n):
            p.linha(i / n, 0, i / n, 1, t)
        if r.random() < .5:
            p.linha(0, .88, 1, .88, t)
    return p


def mesa(r, w, d):
    p, t = Peca(r, w, d, MESA), traco(r)
    c = madeira(r) if r.random() < .6 else (claro(r) if r.random() < .6 else cor(r, 120, 210, 15))
    # de lados iguais, a oval é um círculo; com raio .5, as pontas viram meia-lua
    oval = r.random() < (.6 if .85 < w / d < 1.18 else .15)
    if r.random() < .22:  # tampo de vidro
        c, p.vidro = (r.uniform(150, 225), r.uniform(165, 230), r.uniform(140, 215)), r.uniform(.3, .75)
    p.bloco(0, 0, 1, 1, c, t if r.random() < .8 else None, raio=r.choice([0, 0, .1, .25, .5]), oval=oval, relevo=r.uniform(0, 45))
    if r.random() < .25:  # prato ou bandeja, com ou sem enfeite
        q = r.uniform(.14, .3)
        p.circulo(.5, .5, q, claro(r) if r.random() < .6 else tecido(r)).circulo(.5, .5, q, t, 1)
        for _ in range(int(r.integers(0, 6))):
            p.circulo(.5 + r.uniform(-.08, .08), .5 + r.uniform(-.08, .08), r.uniform(.04, .08), tecido(r))
    if r.random() < .5:  # vaso no meio
        for _ in range(12):
            a, q = r.uniform(0, 6.3), r.uniform(.05, .2) * min(p.w, p.h)
            p.linha(.5, .5, .5 + q * math.cos(a) / p.w, .5 + q * math.sin(a) / p.h, (40, r.uniform(80, 180), 60), 2)
    return p


def escrivaninha(r, w, d):
    p, t = Peca(r, w, d, MESA), traco(r)
    p.bloco(0, 0, 1, 1, madeira(r) if r.random() < .6 else claro(r), t, relevo=r.uniform(0, 25))
    x = r.uniform(.2, .55)
    p.bloco(x, .25, x + .3, .75, cor(r, 30, 200), t, marca=NADA)
    return p


def cadeira(r, w, d):
    """O encosto fica no alto; quem senta olha para baixo."""
    p, t = Peca(r, w, d, CADEIRA), traco(r)
    c = tecido(r) if r.random() < .6 else madeira(r)
    p.bloco(.02, .02, .98, .98, c, t, r.uniform(.08, .5), relevo=r.uniform(0, 35))
    p.bloco(.02, 0, .98, r.uniform(.12, .25), tuple(v * r.uniform(.6, 1) for v in c), t, .2)
    return p


def sofa(r, w, d, canto=False):
    p, t, c = Peca(r, w, d, SOFA), traco(r), tecido(r)
    prof = 1.0
    if canto:  # chaise de um dos lados
        prof = .58
        a, b = (0, r.uniform(.3, .42)) if r.random() < .5 else (r.uniform(.58, .7), 1)
        p.bloco(a, 0, b, 1, c, t, .05, relevo=r.uniform(0, 30))
    p.bloco(0, 0, 1, prof, c, t, .06, relevo=r.uniform(0, 30))
    escuro = tuple(v * r.uniform(.75, 1.02) for v in c)
    p.bloco(0, 0, 1, prof * r.uniform(.2, .32), escuro, t, .1)
    if r.random() < .7:  # braços
        b = r.uniform(.05, .12)
        p.bloco(0, 0, b, prof, escuro, t, .1).bloco(1 - b, 0, 1, prof, escuro, t, .1)
    n = 1 if w < d * 1.3 else int(r.integers(2, 4))
    for i in range(1, n):
        p.linha(i / n, .1, i / n, prof, t)
    for _ in range(int(r.integers(0, 4))):  # almofadas
        x = r.uniform(.05, .75)
        p.bloco(x, prof * r.uniform(.1, .25), x + r.uniform(.12, .22), prof * r.uniform(.45, .65), tecido(r), t, .25, relevo=20)
    return p


def tv(r, w, d):
    """Rack ou painel com a TV. A TV sozinha na parede é um risco preto, igual ao trilho de uma porta: não é marcada."""
    p, t = Peca(r, w, d, TV if d >= 7 and d > w * .1 else NADA), traco(r)
    preto = cor(r, 0, 60, 4)
    if p.h < 7:
        p.bloco(0, 0, 1, 1, preto)
        return p
    p.bloco(0, 0, 1, 1, madeira(r) if r.random() < .6 else claro(r), t, relevo=r.uniform(0, 25))
    x = r.uniform(.1, .25)
    y = r.uniform(.05, .55)
    p.bloco(x, y, 1 - x, y + r.uniform(.12, .22), preto)
    for _ in range(int(r.integers(0, 4))):
        p.circulo(r.uniform(.05, .95), .75, .12, tecido(r))
    return p


def risco(r, w, d):
    """Folha de porta de correr no trilho, cortina ou persiana: fica junto da parede e não é móvel."""
    p = Peca(r, w, d, NADA)
    c = cor(r, 0, 70, 5) if r.random() < .65 else cor(r, 140, 240, 10)
    p.bloco(0, .1, 1, .9, c, traco(r) if r.random() < .5 else None)
    if r.random() < .5:
        for x in (.04, .96):
            p.circulo(x, .5, .5, cor(r, 40, 240))
    return p


def tapete(r, w, d):
    p, c = Peca(r, w, d, TAPETE), cor(r, 90, 235, 14)
    raio = r.choice([0, .15, .3], p=[.7, .15, .15])
    borda, jeito = traco(r) if r.random() < .3 else None, r.random()
    if jeito < .12:  # em arco: um dos lados é redondo
        x = r.uniform(.3, .6)
        p.bloco(0, 0, 1, 1, c, borda, .5).bloco(*((0, 0, x, 1) if r.random() < .5 else (1 - x, 0, 1, 1)), c)
    else:
        p.bloco(0, 0, 1, 1, c, borda, raio, oval=jeito < (.75 if .85 < w / d < 1.18 else .2))
    if raio == 0 and jeito >= .75 and r.random() < .3:  # barra de outra cor
        p.bloco(.05, .05, .95, .95, cor(r, 90, 235, 14), None, raio)
    jeito = r.random()
    if jeito < .3:  # listras
        n = int(r.integers(5, 20))
        for i in range(n):
            if r.random() < .5:
                p.linha(0, i / n, 1, i / n, cor(r, 80, 240, 10), int(r.integers(1, 3)))
            else:
                p.linha(i / n, 0, i / n, 1, cor(r, 80, 240, 10), int(r.integers(1, 3)))
    elif jeito < .75:
        p.im += r.normal(0, r.uniform(4, 18), (p.h, p.w, 1)).astype(np.float32)
    return p


def cuba(p, x0, y0, x1, y1):
    r, t = p.r, traco(p.r)
    metal = r.random() < .5
    c = cor(r, 150, 235, 5) if metal else claro(r)
    if r.random() < .25:  # cuba escura em pedra escura
        c = cor(r, 15, 110, 5)
    oval = r.random() < .4
    p.bloco(x0, y0, x1, y1, c, t, r.uniform(.05, .3), oval, CUBA, relevo=r.uniform(0, 40))
    q = .14
    p.bloco(x0 + (x1 - x0) * q, y0 + (y1 - y0) * q, x1 - (x1 - x0) * q, y1 - (y1 - y0) * q, tuple(v * r.uniform(.75, 1) for v in c), t, .25, oval, CUBA)
    x, y = (x0 + x1) / 2, (y0 + y1) / 2
    p.circulo(x, y, .035, cor(r, 40, 140))
    if r.random() < .8:  # torneira
        p.linha(x, max(0, y0 - .08), x, y0 + (y1 - y0) * .35, cor(r, 60, 200), 2)


def bancada(r, w, d, com_cuba=True):
    p, t = Peca(r, w, d, BANCADA), traco(r)
    p.bloco(0, 0, 1, 1, pedra(r), t)
    if r.random() < .3:
        p.im += r.normal(0, r.uniform(3, 14), (p.h, p.w, 1)).astype(np.float32)
    if com_cuba:
        lado = min(.9, r.uniform(.75, 1.25) * d / w * .85)
        x = r.uniform(.05, max(.06, .95 - lado))
        cuba(p, x, r.uniform(.12, .22), x + lado, r.uniform(.78, .9))
    for _ in range(int(r.integers(0, 3))):  # louça, tábua, panela
        p.circulo(r.random(), r.uniform(.25, .75), r.uniform(.08, .16), tecido(r))
    return p


def fogao(r, w, d):
    p, t = Peca(r, w, d, FOGAO), traco(r)
    c = cor(r, 5, 70, 4) if r.random() < .55 else cor(r, 160, 250, 5)
    boca = cor(r, 120, 230) if c[0] < 100 else cor(r, 10, 90)
    p.bloco(0, 0, 1, 1, c, t, .04, relevo=r.uniform(0, 20))
    if r.random() < .5:
        p.bloco(.08, .08, .92, .86, cor(r, 150, 235) if c[0] > 100 else cor(r, 20, 90), t)
    for a in (.29, .71):
        for b in (.27, .67):
            q = r.uniform(.11, .17)
            p.circulo(a, b, q, boca, int(r.choice([-1, 1, 2]))).circulo(a, b, q * .45, cor(r, 0, 90))
            if r.random() < .5:  # grade
                p.linha(a - .18, b, a + .18, b, cor(r, 0, 60)).linha(a, b - .18, a, b + .18, cor(r, 0, 60))
    for i in range(5):
        p.circulo(.18 + i * .16, .94, .03, cor(r, 60, 230))
    return p


def geladeira(r, w, d):
    p, t = Peca(r, w, d, GELADEIRA), traco(r)
    c = claro(r) if r.random() < .5 else cor(r, 130, 215, 4)
    p.bloco(0, 0, 1, 1, c, t, r.uniform(0, .12), relevo=r.uniform(0, 70))
    p.linha(0, r.uniform(.82, .92), 1, r.uniform(.82, .92), t)
    if r.random() < .5:
        p.bloco(r.uniform(.06, .2), .93, r.uniform(.4, .9), 1, cor(r, 60, 180))
    if r.random() < .25:
        p.linha(0, 0, 1, .85, t).linha(1, 0, 0, .85, t)
    return p


def lavadora(r, w, d):
    p, t = Peca(r, w, d, LAVADORA), traco(r)
    c = claro(r) if r.random() < .7 else cor(r, 120, 210, 5)
    p.bloco(0, 0, 1, 1, c, t, r.uniform(0, .15), relevo=r.uniform(0, 30))
    p.bloco(.04, .03, .96, .2, cor(r, 150, 245), t)
    for i in range(int(r.integers(1, 5))):
        p.circulo(.2 + i * .15, .11, .04, cor(r, 60, 200))
    q = r.uniform(.28, .37)
    p.circulo(.5, .6, q, cor(r, 130, 245)).circulo(.5, .6, q, t, 1).circulo(.5, .6, q * .7, cor(r, 90, 235)).circulo(.5, .6, q * .7, t, 1)
    return p


def tanque(r, w, d):
    p, t = Peca(r, w, d, BANCADA), traco(r)
    p.bloco(0, 0, 1, 1, claro(r), t, .08)
    cuba(p, .1, .14, .9, .9)
    return p


def vaso(r, w, d):
    p, t, c = Peca(r, w, d, VASO), traco(r) if r.random() < .5 else cor(r, 150, 215, 5), claro(r)
    if r.random() < .8:
        p.bloco(.05, 0, .95, .26, c, t, .15, relevo=20)
    p.bloco(.08, .2, .92, 1, c, t, oval=True, relevo=r.uniform(0, 30))
    if r.random() < .75:
        p.bloco(.2, .34, .8, .92, cor(r, 195, 250, 4), t if r.random() < .7 else None, oval=True)
    return p


def lavatorio(r, w, d):
    """Pia sem bancada, só a louça presa na parede."""
    p = Peca(r, w, d, BANCADA)
    c, t = claro(r), traco(r) if r.random() < .5 else cor(r, 150, 215, 5)
    p.bloco(0, 0, 1, 1, c, t, r.uniform(.2, .5), r.random() < .5, relevo=r.uniform(0, 30))
    cuba(p, .14, .2, .86, .9)
    return p


def banco(r, w, d):
    """Banco comprido, para várias pessoas. Conta como cadeira."""
    p, t = Peca(r, w, d, CADEIRA), traco(r)
    p.bloco(0, 0, 1, 1, madeira(r) if r.random() < .6 else tecido(r), t, r.choice([0, .2]), relevo=r.uniform(0, 30))
    return p


def box(r, w, d, fechado):
    """O piso do chuveiro. Só o vidro, o ralo e o chuveiro são desenhados; o resto é o piso do banheiro."""
    p, t = Peca(r, w, d, BOX), traco(r)
    if r.random() < .2:
        p.bloco(0, 0, 1, 1, claro(r))
    p.m[:] = BOX
    vidro = [(0, 1, 1, 1)] + ([] if fechado else [(1, 0, 1, 1)] if r.random() < .5 else [(0, 0, 0, 1)])
    x, y = r.uniform(.3, .7), r.uniform(.25, .5)
    q = np.zeros((p.h, p.w), np.uint8)
    for v in vidro:
        g = int(r.integers(1, 4))
        p.linha(*v, cor(r, 90, 235), g)
        cv2.line(q, (int(v[0] * (p.w - 1)), int(v[1] * (p.h - 1))), (int(v[2] * (p.w - 1)), int(v[3] * (p.h - 1))), 1, g)
    if r.random() < .9:
        raio = max(2, int(r.uniform(.06, .12) * min(p.w, p.h)))
        c = (int(x * p.w), int(y * p.h))
        for z, v in ((p.im, cor(r, 80, 230)), (q, 1)):
            cv2.circle(z, c, raio, v, -1)
            cv2.line(z, (c[0], 0), c, v, 2)
        cv2.circle(p.im, c, raio, t, 1, cv2.LINE_AA)
    p.a = np.maximum(p.a, q)
    return p


# --- o cômodo ---

class Quarto:
    """Um cômodo sendo mobiliado: `im` e `mapa` são recortes dele, e k é quantos pontos cabem num milímetro."""

    def __init__(self, r, im, mapa, k, livre):
        self.r, self.im, self.mapa, self.k = r, im, mapa, k
        self.H, self.W = mapa.shape
        self.cheio = ~livre
        self.folga = r.uniform(45, 125) * k  # o cômodo vai até o meio da parede

    def lado(self, i):
        """Comprimento da parede i: 0 em cima, 1 à direita, 2 embaixo, 3 à esquerda."""
        return self.W if i % 2 == 0 else self.H

    def por(self, fazer, larg, prof, parede, onde, longe=0.0, vira=0, solto=False, *mais):
        """Desenha a peça encostada numa parede. `onde` é o começo dela, em mm; negativo conta do outro canto."""
        k, r = self.k, self.r
        total, f = self.lado(parede) - 2 * self.folga, self.folga
        w, d = larg * k, prof * k
        ao_longo, sai = (d, w) if vira % 2 else (w, d)
        t = onde * k if onde >= 0 else total + onde * k - ao_longo
        if t < -1 or t + ao_longo > total + 1 or longe * k + sai > self.lado(parede + 1) - 2 * f:
            return None
        p = fazer(r, w, d, *mais)
        giro = (parede + vira) % 4  # em quartos de volta, no sentido do relógio
        im, a, m = (np.rot90(v, -giro) for v in (p.im, p.a, p.m))
        h, l = m.shape
        s = f + longe * k
        x, y = {0: (f + t, s), 1: (self.W - s - l, f + t), 2: (f + t, self.H - s - h), 3: (s, f + t)}[parede % 4]
        x, y = int(round(x)), int(round(y))
        if x < 0 or y < 0 or x + l > self.W or y + h > self.H:
            return None
        aqui = np.s_[y:y + h, x:x + l]
        if not solto and self.cheio[aqui].mean() > .02:
            return None
        if solto and self.cheio[aqui].mean() > .5:
            return None
        if self.sombra and p.marca not in (TAPETE, BOX):
            q = max(1, int(self.sombra * k))
            u, v = slice(y + q, min(self.H, y + h + q)), slice(x + q, min(self.W, x + l + q))
            z = self.im[u, v]
            z *= 1 - .35 * a[:z.shape[0], :z.shape[1], None]
        z = self.im[aqui]
        z[a > 0] = im[a > 0] * p.vidro + z[a > 0] * (1 - p.vidro)
        z = self.mapa[aqui]
        z[m > 0] = m[m > 0]
        if p.marca != TAPETE:
            self.cheio[aqui] |= m > 0
        return parede, onde, ao_longo / k

    sombra = 0.0

    def tenta(self, fazer, larg, prof, *mais, paredes=None, longe=0.0, vezes=6):
        """Procura um lugar livre, de preferência num canto."""
        r = self.r
        for _ in range(vezes):
            i = int(r.choice(paredes) if paredes is not None else r.integers(4))
            sobra = (self.lado(i) - 2 * self.folga) / self.k - larg
            if sobra < 0:
                continue
            onde = r.choice([0, sobra]) if r.random() < .55 else r.uniform(0, sobra)
            feito = self.por(fazer, larg, prof, i, onde, longe, 0, False, *mais)
            if feito:
                return i, onde
        return None


def _dormir(q):
    r = q.r
    if r.random() < .15:
        w, d = r.uniform(1200, 2400), r.uniform(1000, 1900)
        q.tenta(tapete, w if r.random() < .6 else d, d, longe=r.uniform(100, 900))
    dupla = r.random() < .25
    larg = r.uniform(780, 1000) if dupla or r.random() < .4 else r.uniform(1350, 1950)
    prof = r.uniform(1850, 2050)
    achou = q.tenta(cama, larg, prof)
    if achou:
        i, onde = achou
        c = r.uniform(350, 550)
        if r.random() < .5:  # tapete que aparece em volta da cama; ela é desenhada de novo por cima
            sobra, desce = r.uniform(150, 800), r.uniform(150, 900)
            de = max(0, onde - sobra)
            antes = q.cheio.copy()
            q.cheio[:] = False
            if q.por(tapete, min(larg + sobra * 2, (q.lado(i) - 2 * q.folga) / q.k - de), prof + r.uniform(0, 500) - desce, i, de, desce):
                q.por(cama, larg, prof, i, onde)
            q.cheio[:] = antes
        if dupla:
            q.por(cama, larg, prof, i, onde + larg + r.uniform(300, 900))
        for x in (onde - c - r.uniform(0, 60), onde + larg + r.uniform(0, 60)):
            if x >= 0 and r.random() < .7:
                q.por(criado, c, r.uniform(330, 450), i, x)
        if r.random() < .5:
            q.tenta(tv, r.uniform(800, 1500), r.choice([r.uniform(50, 110), r.uniform(280, 450)]), paredes=[(i + 2) % 4])
    if r.random() < .85:
        q.tenta(armario, r.uniform(1000, 2800), r.uniform(520, 650))
    if r.random() < .5:
        w, d = r.uniform(800, 1500), r.uniform(420, 600)
        achou = q.tenta(escrivaninha, w, d)
        if achou:
            _senta(q, achou[0], achou[1] + w / 2, d)


def _senta(q, parede, meio, prof):
    """Cadeira de frente para uma mesa encostada na parede."""
    r, c = q.r, q.r.uniform(400, 560)
    q.por(cadeira, c, c, parede, max(0, meio - c / 2), prof - r.uniform(-60, 230), 2, True)


def _jantar(q, longe_max=1500):
    r = q.r
    comp, larg = r.uniform(700, 2200), r.uniform(650, 1000)
    if r.random() < .3:  # tão larga quanto comprida: em geral, redonda
        comp = larg = r.uniform(750, 1350)
    c = r.uniform(380, 540)
    i = int(r.integers(4))
    encosta = r.random() < .45
    longe = 0 if encosta else r.uniform(c, c + longe_max)
    total = (q.lado(i) - 2 * q.folga) / q.k
    if total < larg + 2 * c:
        return
    onde = r.uniform(c * .8, total - larg - c * .8)
    n = max(1, int(comp // 600)) if comp != larg else 1
    entra = r.uniform(-60, c * .55)  # quanto a cadeira entra embaixo da mesa
    postos = []
    for j in range(n):
        s = longe + (j + .5) * comp / n - c / 2
        # de lado para a parede: a cadeira da esquerda olha para a direita, e vice-versa
        postos += [(onde - c + entra, s, 3), (onde + larg - entra, s, 1)]
    if not encosta and r.random() < (.75 if comp == larg else .3):
        postos += [(onde + larg / 2 - c / 2, longe - c + entra, 0), (onde + larg / 2 - c / 2, longe + comp - entra, 2)]
    antes = q.cheio.copy()
    sorte = int(r.integers(1 << 30))

    def tampo(_, w, d):  # é desenhado antes e depois das cadeiras, e precisa sair igual
        return mesa(np.random.default_rng(sorte), w, d)

    if not q.por(tampo, larg, comp, i, onde, longe):
        return
    q.cheio[:] = antes
    if comp > 1200 and r.random() < .3:  # um dos lados tem banco no lugar das cadeiras
        lado, fundo = int(r.choice([1, 3])), r.uniform(320, 480)
        postos = [p for p in postos if p[2] != lado]
        q.por(banco, comp * r.uniform(.75, 1), fundo, i, onde + larg - entra if lado == 1 else max(0, onde - fundo + entra), longe + comp * .05, lado, True)
    for x, s, vira in postos:
        if x >= 0 and s >= 0:
            q.por(cadeira, c, c, i, x, s, vira, True)
    q.por(tampo, larg, comp, i, onde, longe, 0, True)


def _estar(q):
    r = q.r
    larg, canto = r.uniform(1400, 2700), r.random() < .4
    prof = r.uniform(1300, 1750) if canto else r.uniform(780, 1000)
    i = int(r.integers(4))
    total = (q.lado(i) - 2 * q.folga) / q.k
    if total < larg:
        return
    onde, longe = r.uniform(0, total - larg), 0 if r.random() < .75 else r.uniform(200, 2500)
    if r.random() < .75:
        w, d = larg * r.uniform(.7, 1.3), r.uniform(1100, 2300)
        q.por(tapete, w, d, i, max(0, onde + larg / 2 - w / 2), longe + prof * r.uniform(.4, 1.1))
    q.por(sofa, larg, prof, i, onde, longe, 0, False, canto)
    w = r.uniform(1000, 2400)
    d = r.choice([r.uniform(50, 110), r.uniform(280, 480)], p=[.2, .8])
    outro = total - (onde + larg / 2) - w / 2  # a parede da frente corre no outro sentido, mas `por` mede igual
    q.por(tv, w, d, (i + 2) % 4, min(max(0, total - outro - w), max(0, total - w)))
    if r.random() < .5:  # mesa de centro, que fica no meio da sala
        w, d = r.uniform(450, 1000), r.uniform(400, 700)
        q.por(mesa, w, w if r.random() < .4 else d, i, onde + larg * r.uniform(.25, .5), longe + prof + r.uniform(250, 600))
    for _ in range(int(r.integers(0, 3))):  # poltronas
        t = r.uniform(650, 900)
        q.tenta(sofa, t, t)


def _cozinhar(q):
    r = q.r
    pia, prof = r.uniform(900, 2600), r.uniform(520, 680)
    fogo, frio = r.uniform(480, 760), r.uniform(580, 850)
    ordem = ['pia', 'fogo'] if r.random() < .7 else ['pia', 'fogo', 'pedra']
    r.shuffle(ordem)
    if r.random() < .8:
        ordem = ['frio', *ordem] if r.random() < .5 else [*ordem, 'frio']
    medidas = {'pia': pia, 'fogo': fogo, 'pedra': r.uniform(300, 900), 'frio': frio}
    total = sum(medidas[n] for n in ordem)
    for i in r.permutation(4):
        sobra = (q.lado(i) - 2 * q.folga) / q.k - total
        if sobra < 0:
            continue
        x = r.choice([0, sobra])
        cooktop = r.random() < .5
        tom = pedra(r)
        for n in ordem:
            if n in ('pia', 'pedra') or (n == 'fogo' and cooktop):
                def tampo(r, w, d, tem=n == 'pia'):
                    p = bancada(r, w, d, False)
                    p.bloco(0, 0, 1, 1, tom)
                    if tem:
                        lado = min(.9, r.uniform(.7, 1.1) * d / w)
                        a = r.uniform(.05, max(.06, .95 - lado))
                        cuba(p, a, .16, a + lado, .84)
                    return p
                q.por(tampo, medidas[n], prof, int(i), x)
            if n == 'fogo':
                m = fogo * (.85 if cooktop else 1)
                q.por(fogao, m, prof * (.8 if cooktop else 1), int(i), x + (fogo - m) / 2, prof * .1 if cooktop else 0, 0, True)
            if n == 'frio':
                q.por(geladeira, frio - 30, r.uniform(600, 760), int(i), x + 15)
            x += medidas[n]
        break
    else:
        q.tenta(fogao, fogo, prof)
        q.tenta(geladeira, frio, 680)
        q.tenta(bancada, 900, prof)
    if r.random() < .3:
        _balcao(q)


def _balcao(q):
    """Ilha ou bancada solta, às vezes com banquetas de um lado."""
    r = q.r
    comp, prof, longe = r.uniform(900, 2600), r.uniform(400, 700), r.choice([0, r.uniform(900, 1600)])
    achou = q.tenta(bancada, comp, prof, r.random() < .3, longe=longe)
    if achou and r.random() < .6:
        i, onde = achou
        c = r.uniform(300, 480)
        n = max(1, int(comp // r.uniform(450, 750)))
        for j in range(n):
            q.por(cadeira, c, c, i, onde + (j + .5) * comp / n - c / 2, longe + prof - r.uniform(0, c * .3), 2, True)


def _lavar(q):
    r = q.r
    q.tenta(tanque, r.uniform(450, 650), r.uniform(430, 600))
    q.tenta(lavadora, r.uniform(580, 720), r.uniform(560, 720))


def _banhar(q):
    r = q.r
    if r.random() < .85:
        i = int(r.integers(4))
        total = (q.lado(i) - 2 * q.folga) / q.k
        fechado = total < 1700
        larg = total if fechado else r.uniform(800, 1200)
        q.por(box, larg, r.uniform(750, 1050), i, 0 if fechado or r.random() < .5 else total - larg, 0, 0, False, fechado)
    q.tenta(vaso, r.uniform(350, 430), r.uniform(560, 720), vezes=12)
    if r.random() < .3:
        q.tenta(lavatorio, r.uniform(380, 620), r.uniform(330, 500), vezes=12)
    else:
        q.tenta(bancada, r.uniform(420, 1300), r.uniform(330, 560), vezes=12)


def _guardar(q):
    for i in q.r.permutation(4)[:int(q.r.integers(1, 4))]:
        total = (q.lado(i) - 2 * q.folga) / q.k
        q.por(armario, total * (1 if q.r.random() < .5 else q.r.uniform(.5, 1)), q.r.uniform(450, 620), int(i), 0)


def _varanda(q):
    r = q.r
    if r.random() < .6:
        _jantar(q, 800)
    for _ in range(int(r.integers(0, 3))):
        t = r.uniform(650, 900)
        q.tenta(sofa, t, t, longe=r.uniform(0, 300))
    if r.random() < .5:
        q.tenta(bancada, r.uniform(1000, 4000), r.uniform(500, 680), r.random() < .6)
    if r.random() < .35:
        _balcao(q)


def _enfeites(q):
    """Coisas que não são móvel e não podem ser marcadas: vasos, quadros, caixas."""
    r = q.r

    def folhagem(r, w, d):
        p = Peca(r, w, d, NADA)
        for _ in range(20):
            a, s = r.uniform(0, 6.3), r.uniform(.2, .5)
            fim = (int(p.w * (.5 + s * math.cos(a))), int(p.h * (.5 + s * math.sin(a))))
            cv2.line(p.im, (p.w // 2, p.h // 2), fim, (40, r.uniform(80, 190), 50), 2, cv2.LINE_AA)
            cv2.line(p.a, (p.w // 2, p.h // 2), fim, 1, 2)
        return p

    def caixote(r, w, d):
        p = Peca(r, w, d, NADA)
        return p.bloco(0, 0, 1, 1, tecido(r), traco(r))

    for _ in range(int(r.integers(0, 3))):
        q.tenta(risco, r.uniform(500, 1800), r.uniform(35, 130), longe=r.choice([0, r.uniform(20, 200)]))
    for _ in range(int(r.integers(0, 3))):
        t = r.uniform(250, 600)
        q.tenta(folhagem if r.random() < .7 else caixote, t, t)


def mobiliar(r, im, mapa, k, livre):
    """Escolhe o que o cômodo é, pelo tamanho, e o mobilia. `livre` é o que está dentro dele."""
    q = Quarto(r, im, mapa, k, livre)
    q.sombra = r.uniform(20, 70) if r.random() < .5 else 0.0
    area = livre.sum() / k ** 2 / 1e6
    if area < 2.2:
        jeito = r.choice(['banho', 'lavar', 'guardar'])
    elif area < 6:
        jeito = r.choice(['banho', 'lavar', 'guardar', 'cozinha', 'dormir', 'varanda'], p=[.4, .12, .1, .2, .1, .08])
    elif area < 15:
        jeito = r.choice(['dormir', 'cozinha', 'estar', 'varanda', 'banho'], p=[.5, .17, .18, .1, .05])
    else:
        jeito = r.choice(['dormir', 'aberto', 'estar', 'varanda'], p=[.2, .5, .22, .08])
    passos = {'banho': [_banhar], 'lavar': [_lavar], 'guardar': [_guardar], 'cozinha': [_cozinhar], 'dormir': [_dormir],
              'varanda': [_varanda], 'estar': [_estar, _jantar], 'aberto': [_cozinhar, _estar, _jantar]}[jeito]
    if jeito == 'cozinha' and r.random() < .35:
        passos = [_cozinhar, _lavar]
    if jeito == 'dormir' and area > 14 and r.random() < .3:
        passos = [_dormir, _guardar]
    for passo in [*passos, _enfeites]:
        passo(q)


# --- a imagem ---

def revelar(r, im, mapa, lado):
    """Giro de 90 graus, espelho, um pouco de torto, luz e perda de nitidez. A resposta acompanha."""
    n = im.shape[0]
    g, z = math.radians(r.normal(0, .8)), r.uniform(.97, 1.03)
    M = np.array([[z * math.cos(g), -z * math.sin(g), 0], [z * math.sin(g), z * math.cos(g), 0]], np.float32)
    M[:, 1] += r.normal(0, .008, 2)
    M[:, 2] = n / 2 - M[:, :2] @ (n / 2, n / 2) + r.normal(0, 6, 2)
    im = cv2.warpAffine(im, M, (n, n), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    mapa = cv2.warpAffine(mapa, M, (n, n), flags=cv2.INTER_NEAREST, borderValue=0)
    if r.random() < .5:
        im, mapa = im[:, ::-1], mapa[:, ::-1]
    k = int(r.integers(4))
    im, mapa = np.ascontiguousarray(np.rot90(im, k)), np.ascontiguousarray(np.rot90(mapa, k))
    if n != lado:
        im, mapa = cv2.resize(im, (lado, lado), interpolation=cv2.INTER_AREA), cv2.resize(mapa, (lado, lado), interpolation=cv2.INTER_NEAREST)
    if r.random() < .45:  # imagem pequena, ampliada
        s = r.uniform(.4, .85)
        im = cv2.resize(cv2.resize(im, None, fx=s, fy=s, interpolation=cv2.INTER_AREA), (lado, lado), interpolation=cv2.INTER_LINEAR)
    if r.random() < .5:
        im = im * (1 + ruido(r, lado, lado, lado / r.uniform(1.5, 4)) * r.uniform(.02, .15))[..., None]
        if r.random() < .3:  # sombra de quem fotografa
            im = im * (1 - np.clip(ruido(r, lado, lado, lado / 1.5) * .5 + .2, 0, .45))[..., None]
        im = im * r.uniform(.5, 1.08) * (1 + r.normal(0, .05, 3)) + r.uniform(0, 25)
    if r.random() < .5:
        im = cv2.GaussianBlur(im, (0, 0), r.uniform(.3, 1.4))
    im = np.clip(im + r.normal(0, r.uniform(0, 6), im.shape), 0, 255).astype(np.uint8)
    if r.random() < .12:
        im = np.repeat(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)[..., None], 3, -1)
    if r.random() < .6:
        im = cv2.imdecode(cv2.imencode('.jpg', im, [cv2.IMWRITE_JPEG_QUALITY, int(r.integers(35, 95))])[1], cv2.IMREAD_COLOR)
    return im, mapa


def exemplos(semente, lado=512, quantos=2):
    """Uma planta e alguns recortes dela, cada um com a sua luz. Desenhar é o que mais demora."""
    r = np.random.default_rng(semente)
    n = int(r.choice([lado, lado * 5 // 4]))
    escala = n / lado / r.uniform(15, 32)
    gerador.TELA = max(n, int(min(17500 * escala, 1400)))
    im, _, mapa = gerador.desenhar(r, mobiliar, escala)
    ys, xs = np.nonzero(mapa)
    saida = []
    for _ in range(quantos):
        i = r.integers(len(ys)) if len(ys) else None
        y, x = (ys[i], xs[i]) if len(ys) else (n // 2, n // 2)
        y, x = (int(np.clip(v - n * r.uniform(.25, .75), 0, gerador.TELA - n)) for v in (y, x))
        saida.append(revelar(r, im[y:y + n, x:x + n], mapa[y:y + n, x:x + n], lado))
    return saida


CORES = np.array([[0, 0, 0], [60, 60, 230], [150, 150, 255], [0, 140, 255], [0, 90, 140], [40, 200, 240], [0, 255, 255], [60, 190, 60],
                  [255, 60, 255], [190, 190, 120], [230, 120, 30], [255, 220, 60], [30, 30, 140], [255, 160, 160], [160, 60, 160],
                  [120, 255, 120], [255, 200, 0]], np.uint8)


def pintar(im, mapa):
    s = im.copy()
    s[mapa > 0] = (im[mapa > 0] * .3 + CORES[mapa[mapa > 0]] * .7).astype(np.uint8)
    return s


if __name__ == '__main__':
    import sys
    import time
    t = time.time()
    pares = [p for i in range(6) for p in exemplos(i)]
    print(f'{(time.time() - t) / 12 * 1000:.0f} ms por recorte')
    linhas = [np.hstack([v for a, b in pares[i:i + 4] for v in (a, pintar(a, b))]) for i in (0, 4, 8)]
    cv2.imwrite(sys.argv[1], cv2.resize(np.vstack(linhas), None, fx=.62, fy=.62, interpolation=cv2.INTER_AREA))
