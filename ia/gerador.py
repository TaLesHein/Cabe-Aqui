"""Cria plantas falsas já com a resposta certa: imagem e, para cada ponto, o que ele é.

Tudo é desenhado por código. Nenhuma planta de terceiros entra no treino.
"""
import math

import cv2
import numpy as np

FUNDO, PAREDE, PORTA, JANELA = 0, 1, 2, 3
# desenhados como janela, mas o primeiro conta como porta
VIDRO, GUARDA_CORPO = 4, 5
CLASSES = ('fundo', 'parede', 'porta', 'janela')
TELA = 768
CELULA = 50  # mm
FONTES = (cv2.FONT_HERSHEY_SIMPLEX, cv2.FONT_HERSHEY_DUPLEX, cv2.FONT_HERSHEY_COMPLEX, cv2.FONT_HERSHEY_TRIPLEX)
NOMES = ('SALA', 'COZINHA', 'QUARTO', 'DORMITORIO 01', 'DORMITORIO 02', 'BANHO', 'BANHO 01', 'A.S', 'SERVICO',
         'TERRACO', 'VARANDA', 'SUITE', 'HALL', 'LAVABO', 'Sala', 'Quarto', 'Cozinha', 'Banheiro', 'Closet')


# --- a planta, em milímetros ---

def dividir(r, x, y, w, h, alvo, saida):
    """Corta um retângulo em cômodos, sempre no lado mais comprido."""
    menor = 1200
    if alvo <= 1 or max(w, h) < 2 * menor + 400:
        saida.append((x, y, w, h))
        return
    deitado = w > h if r.random() < 0.85 else w <= h
    lado = w if deitado else h
    if lado < 2 * menor:
        saida.append((x, y, w, h))
        return
    corte = int(np.clip(lado * r.uniform(0.3, 0.7), menor, lado - menor)) // CELULA * CELULA
    a = max(1, round(alvo * corte / lado))
    b = max(1, alvo - a)
    if deitado:
        dividir(r, x, y, corte, h, a, saida)
        dividir(r, x + corte, y, w - corte, h, b, saida)
    else:
        dividir(r, x, y, w, corte, a, saida)
        dividir(r, x, y + corte, w, h - corte, b, saida)


def trechos(grade):
    """Trechos de parede: onde a grade troca de cômodo. (deitado, linha, início, fim, a, b)"""
    saida = []
    for deitado in (False, True):
        g = grade.T if deitado else grade
        for c in range(1, g.shape[1]):
            a, b = g[:, c - 1], g[:, c]
            i = 0
            while i < len(a):
                if a[i] == b[i]:
                    i += 1
                    continue
                j = i
                while j < len(a) and a[j] == a[i] and b[j] == b[i]:
                    j += 1
                saida.append((deitado, c * CELULA, i * CELULA, j * CELULA, int(a[i]), int(b[i])))
                i = j
    return saida


def recortar(r, grade, novo, larg, comp):
    """Tira um cômodo pequeno do canto de um maior: lavabo, closet, roupeiro ou duto."""
    for i in r.permutation(np.unique(grade)[1:]):
        ys, xs = np.nonzero(grade == i)
        a, b = int(r.uniform(*larg)) // CELULA, int(r.uniform(*comp)) // CELULA
        if r.random() < .5:
            a, b = b, a
        if xs.max() - xs.min() < a + 1100 // CELULA or ys.max() - ys.min() < b + 1100 // CELULA:
            continue
        x = xs.min() if r.random() < .5 else xs.max() + 1 - a
        y = ys.min() if r.random() < .5 else ys.max() + 1 - b
        if (grade[y:y + b, x:x + a] == i).all():
            grade[y:y + b, x:x + a] = novo
            return True
    return False


def planta(r):
    grande = r.random() < .45
    if grande:
        w, h = (int(r.uniform(*t)) // CELULA * CELULA for t in ((9000, 16000), (6000, 11500)))
        if r.random() < .3:
            w, h = h, w
    else:
        w, h = (int(r.uniform(4500, 11000)) // CELULA * CELULA for _ in range(2))
    comodos = []
    dividir(r, 0, 0, w, h, int(r.integers(6, 14) if grande else r.integers(3, 10)), comodos)
    margem = 2
    grade = np.zeros((h // CELULA + 2 * margem, w // CELULA + 2 * margem), np.int32)
    for i, (x, y, cw, ch) in enumerate(comodos, 1):
        grade[y // CELULA + margem:(y + ch) // CELULA + margem, x // CELULA + margem:(x + cw) // CELULA + margem] = i
    # apartamento em L: tira cômodos de canto
    for i, (x, y, cw, ch) in enumerate(comodos, 1):
        canto = (x == 0 or x + cw == w) and (y == 0 or y + ch == h)
        if canto and len(comodos) > 3 and r.random() < 0.22 and len(np.unique(grade)) > 4:
            grade[grade == i] = 0
    # reentrância pequena na quina
    if r.random() < 0.35:
        n = int(r.integers(6, 24))
        ys, xs = np.nonzero(grade)
        cy, cx = (ys.min(), ys.max() + 1 - n)[r.integers(2)], (xs.min(), xs.max() + 1 - n // 2)[r.integers(2)]
        grade[cy:cy + n, cx:cx + n // 2] = 0
    dutos, total = set(), len(comodos)
    for _ in range(int(r.integers(0, 5 if grande else 3))):
        duto = r.random() < .45
        if recortar(r, grade, total + 1, *(((350, 900), (500, 1700)) if duto else ((900, 1600), (1100, 2400)))):
            total += 1
            if duto:
                dutos.add(total)
    paredes, vaos = [], []
    externa, interna = r.uniform(120, 260), r.uniform(70, 170)
    if r.random() < 0.35:
        interna = externa
    todos = trechos(grade)
    unidos = {0: 0}
    raiz = {i: i for i in range(total + 1)}
    beira = sorted({a + b for *_, a, b in todos if (a == 0 or b == 0)} - dutos)
    tamanho = {i: (grade == i).sum() * CELULA ** 2 / 1e6 for i in beira}
    terracos = {int(i) for i in r.permutation([i for i in beira if tamanho[i] > 2])[:2] if r.random() < .3} if len(beira) > 3 else set()

    def topo(i):
        while raiz[i] != i:
            i = raiz[i]
        return i

    tem_entrada = False
    for k in r.permutation(len(todos)):
        d, linha, ini, fim, a, b = todos[k]
        fora = a == 0 or b == 0
        esp = externa if fora else interna
        comp = fim - ini
        if a in dutos or b in dutos:
            paredes.append((d, linha, ini, fim, esp))
            continue
        terraco = a in terracos or b in terracos
        if not fora and not terraco and comp > 1500 and r.random() < 0.13:  # cômodos abertos um para o outro
            raiz[topo(a)] = topo(b)
            if r.random() < 0.5:
                sobra = r.uniform(200, 700)
                paredes.append((d, linha, ini, ini + sobra, esp))
            continue
        if not fora and r.random() < .1:
            esp = externa
        paredes.append((d, linha, ini, fim, esp))
        if r.random() < .06:  # pilar, mais grosso que a parede
            paredes.append((d, linha, ini, ini + r.uniform(150, 600), esp * r.uniform(1.4, 3)))
        if fora and terraco and comp > 900 and r.random() < .8:
            vaos.append((GUARDA_CORPO, d, linha, ini + externa / 2, fim - externa / 2, esp))
            continue
        livre = comp - externa - 200
        if livre < 500:
            continue

        def lugar(larg):
            folga = (comp - larg) / 2 - externa / 2 - 40
            meio = (ini + fim) / 2
            if folga <= 0:
                return None
            onde = r.choice([-1, 1]) * folga * (1 if r.random() < 0.5 else r.random())
            return meio + onde - larg / 2

        if not fora:
            if livre > 1200 and r.random() < (.75 if terraco else .07):
                larg = min(livre, r.uniform(1200, 3200))
                p = lugar(larg)
                if p is not None:
                    raiz[topo(a)] = topo(b)
                    vaos.append((VIDRO, d, linha, p, p + larg, esp))
                    continue
            if topo(a) != topo(b) or r.random() < 0.08:
                larg = min(livre, r.uniform(600, 1000))
                p = lugar(larg)
                if p is not None:
                    raiz[topo(a)] = topo(b)
                    vaos.append((PORTA, d, linha, p, p + larg, esp))
        elif not tem_entrada and not terraco and r.random() < 0.55:
            larg = min(livre, r.uniform(750, 1050))
            p = lugar(larg)
            if p is not None:
                tem_entrada = True
                vaos.append((PORTA, d, linha, p, p + larg, esp, True, a == 0))
        elif r.random() < 0.7:
            larg = min(livre, r.choice([r.uniform(500, 900), r.uniform(1000, 2400)]))
            p = lugar(larg)
            if p is not None:
                vaos.append((JANELA, d, linha, p, p + larg, esp))
    return grade, paredes, vaos, dutos


# --- o desenho ---

def cor(r, a, b, tinge=8):
    base = r.uniform(a, b)
    return tuple(float(np.clip(base + r.uniform(-tinge, tinge), 0, 255)) for _ in range(3))


def ruido(r, h, w, escala):
    m = r.normal(0, 1, (max(2, int(h / escala)), max(2, int(w / escala)))).astype(np.float32)
    return cv2.resize(m, (w, h), interpolation=cv2.INTER_CUBIC)


def piso(r, h, w, k):
    """Um piso: liso, cerâmica ou madeira."""
    tipo = r.choice(['liso', 'ceramica', 'madeira'], p=[0.3, 0.42, 0.28])
    if tipo == 'madeira':
        base = np.array([r.uniform(70, 170), r.uniform(110, 190), r.uniform(150, 225)], np.float32)
    else:
        base = np.array(cor(r, 165, 255, 8), np.float32)
    im = np.ones((h, w, 3), np.float32) * base
    if tipo == 'madeira':
        larg = max(3, int(r.uniform(100, 220) * k))
        deitado = r.random() < 0.5
        n = h if deitado else w
        for i in range(0, n, larg):
            t = r.uniform(-16, 16)
            if deitado:
                im[i:i + larg] += t
                im[i:i + 1] -= 18
            else:
                im[:, i:i + larg] += t
                im[:, i:i + 1] -= 18
        im += ruido(r, h, w, 5)[..., None] * 5
    elif tipo == 'ceramica':
        lado = max(6, int(r.uniform(300, 900) * k))
        ox, oy = r.integers(0, lado, 2)
        t = r.uniform(12, 70)
        im[oy::lado] -= t
        im[:, ox::lado] -= t
    if r.random() < 0.5:
        im += ruido(r, h, w, 3)[..., None] * r.uniform(1, 6)
    return im


def caixa(im, x0, y0, x1, y1, c, borda=None, e=1):
    p, q = (int(round(x0)), int(round(y0))), (int(round(x1)), int(round(y1)))
    cv2.rectangle(im, p, q, c, -1)
    if borda is not None:
        cv2.rectangle(im, p, q, borda, e, cv2.LINE_AA)


def movel(r, im, x0, y0, x1, y1, k):
    """Um móvel dentro da caixa dada. Escuros e compridos de propósito: são os que imitam parede."""
    w, h = x1 - x0, y1 - y0
    if w < 4 or h < 4:
        return
    linha = r.random() < 0.35  # planta só de traço
    escuro = cor(r, 0, 90)
    tipo = r.choice(['cama', 'armario', 'bancada', 'fogao', 'sofa', 'mesa', 'louca', 'tapete', 'planta', 'tv', 'shaft', 'caixa'])
    clara = cor(r, 190, 255) if linha else cor(r, 90, 250, 30)
    if r.random() < 0.4 and not linha:
        s = im.copy()
        d = max(1, int(60 * k))
        caixa(s, x0 + d, y0 + d, x1 + d, y1 + d, (60, 60, 60))
        cv2.addWeighted(s, 0.35, im, 0.65, 0, im)
    if tipo == 'cama':
        caixa(im, x0, y0, x1, y1, clara, escuro)
        caixa(im, x0, y0 + h * .35, x1, y1, cor(r, 70, 250, 35), escuro)
        for a, b in ((.08, .45), (.55, .92)):
            caixa(im, x0 + w * a, y0 + h * .06, x0 + w * b, y0 + h * .26, cor(r, 200, 255), escuro)
    elif tipo == 'armario':
        caixa(im, x0, y0, x1, y1, clara, cor(r, 0, 255), int(r.integers(1, 4)))
        passo = max(3, 70 * k)
        t = 0.0
        while t < max(w, h):
            j = r.uniform(-passo / 2, passo / 2)
            if w > h:
                cv2.line(im, (int(x0 + t), int(y0 + 2)), (int(x0 + t + j), int(y1 - 2)), escuro, 1, cv2.LINE_AA)
            else:
                cv2.line(im, (int(x0 + 2), int(y0 + t)), (int(x1 - 2), int(y0 + t + j)), escuro, 1, cv2.LINE_AA)
            t += passo * r.uniform(.6, 1.6)
    elif tipo == 'bancada':
        caixa(im, x0, y0, x1, y1, clara if linha else cor(r, 15, 110, 6), escuro)
        caixa(im, x0 + w * .3, y0 + h * .25, x0 + w * .6, y0 + h * .75, cor(r, 10, 230), cor(r, 0, 200))
    elif tipo == 'fogao':
        caixa(im, x0, y0, x1, y1, clara, escuro)
        for a in (.28, .72):
            for b in (.28, .72):
                cv2.circle(im, (int(x0 + w * a), int(y0 + h * b)), max(2, int(min(w, h) * .16)), escuro, 1 if linha else 2, cv2.LINE_AA)
    elif tipo == 'sofa':
        caixa(im, x0, y0, x1, y1, clara, escuro)
        caixa(im, x0, y0, x1, y0 + h * .3, cor(r, 80, 240, 20), escuro)
        cv2.line(im, (int(x0 + w / 2), int(y0)), (int(x0 + w / 2), int(y1)), escuro, 1, cv2.LINE_AA)
    elif tipo == 'mesa':
        for a in (.25, .75):
            for b in (0, 1):
                cx, cy, q = x0 + w * a, y0 + h * b, min(w, h) * .18
                caixa(im, cx - q, cy - q, cx + q, cy + q, cor(r, 40, 250, 25), escuro)
        caixa(im, x0, y0 + h * .1, x1, y1 - h * .1, clara, escuro)
    elif tipo == 'louca':
        c = (int(x0 + w / 2), int(y0 + h / 2))
        cv2.ellipse(im, c, (max(2, int(w * .4)), max(2, int(h * .45))), 0, 0, 360, cor(r, 215, 255, 5), -1, cv2.LINE_AA)
        cv2.ellipse(im, c, (max(2, int(w * .4)), max(2, int(h * .45))), 0, 0, 360, escuro, 1, cv2.LINE_AA)
    elif tipo == 'tapete':
        s = im.copy()
        caixa(s, x0, y0, x1, y1, cor(r, 80, 220, 20))
        im[:] = cv2.addWeighted(s, .8, im, .2, 0)
    elif tipo == 'planta':
        c = (x0 + w / 2, y0 + h / 2)
        for _ in range(18):
            a, q = r.uniform(0, 6.3), min(w, h) * r.uniform(.2, .5)
            cv2.line(im, (int(c[0]), int(c[1])), (int(c[0] + q * math.cos(a)), int(c[1] + q * math.sin(a))), (40, r.uniform(80, 190), 50), 2, cv2.LINE_AA)
    elif tipo == 'tv':
        e = max(2, 70 * k)
        caixa(im, x0, y0, x1 if w > h else x0 + e, y0 + e if w > h else y1, cor(r, 0, 60, 4))
    elif tipo == 'shaft':
        caixa(im, x0, y0, x1, y1, cor(r, 235, 255, 3), escuro)
        cv2.line(im, (int(x0), int(y0)), (int(x1), int(y1)), escuro, 1, cv2.LINE_AA)
        cv2.line(im, (int(x1), int(y0)), (int(x0), int(y1)), escuro, 1, cv2.LINE_AA)
    else:
        caixa(im, x0, y0, x1, y1, clara, escuro if r.random() < .7 else None)


def texto(r, im, s, x, y, alt, c, giro=0):
    f, e = FONTES[r.integers(len(FONTES))], int(r.integers(1, 3))
    esc = alt / 22
    (w, h), b = cv2.getTextSize(s, f, esc, e)
    m = np.zeros((h + b + 4, w + 4), np.uint8)
    cv2.putText(m, s, (2, h + 1), f, esc, 255, e, cv2.LINE_AA)
    m = np.rot90(m, giro)
    x0, y0 = int(x - m.shape[1] / 2), int(y - m.shape[0] / 2)
    if x0 < 0 or y0 < 0 or x0 + m.shape[1] > im.shape[1] or y0 + m.shape[0] > im.shape[0]:
        return
    a = (m / 255.0)[..., None]
    z = im[y0:y0 + m.shape[0], x0:x0 + m.shape[1]]
    z[:] = z * (1 - a) + np.array(c) * a


def desenhar(r, mobiliar=None, escala=None):
    """A imagem e o mapa de paredes. Com `mobiliar`, também o mapa de móveis; `escala` limita os pontos por mm."""
    grade, paredes, vaos, dutos = planta(r)
    H, W = grade.shape[0] * CELULA, grade.shape[1] * CELULA
    k = min(TELA * r.uniform(0.68, 0.97) / max(H, W), escala or 1)
    ox, oy = (TELA - W * k) * r.uniform(.25, .75), (TELA - H * k) * r.uniform(.25, .75)
    papel = np.array(cor(r, 205, 255, 6), np.float32)
    im = np.ones((TELA, TELA, 3), np.float32) * papel
    mapa, moveis = np.zeros((TELA, TELA), np.uint8), np.zeros((TELA, TELA), np.uint8)
    X, Y = (lambda v: ox + v * k), (lambda v: oy + v * k)

    if r.random() < 0.4:  # sombra do apartamento no papel
        g = cv2.resize((grade > 0).astype(np.float32), (int(W * k), int(H * k)), interpolation=cv2.INTER_NEAREST)
        s = np.zeros((TELA, TELA), np.float32)
        s[int(oy):int(oy) + g.shape[0], int(ox):int(ox) + g.shape[1]] = g
        s = cv2.GaussianBlur(s, (0, 0), r.uniform(4, 14))
        im *= 1 - s[..., None] * r.uniform(.2, .6)

    simples = r.random() < 0.3
    mesmo = piso(r, TELA, TELA, k) if r.random() < 0.3 else None
    for i in np.unique(grade):
        if i == 0:
            continue
        ys, xs = np.nonzero(grade == i)
        x0, x1 = X(xs.min() * CELULA), X((xs.max() + 1) * CELULA)
        y0, y1 = Y(ys.min() * CELULA), Y((ys.max() + 1) * CELULA)
        a, b, c, d = (int(round(v)) for v in (x0, y0, x1, y1))
        dentro = cv2.resize((grade[ys.min():ys.max() + 1, xs.min():xs.max() + 1] == i).astype(np.uint8), (c - a, d - b), interpolation=cv2.INTER_NEAREST) > 0
        chao = np.ones((d - b, c - a, 3), np.float32) * papel if simples else (mesmo[b:d, a:c] if mesmo is not None else piso(r, d - b, c - a, k))
        z = im[b:d, a:c]
        z[dentro] = chao[dentro]
        if i in dutos:
            z[dentro] = cor(r, 200, 255, 3)
            if r.random() < .8:
                t = cor(r, 0, 120, 4)
                cv2.line(im, (a, b), (c, d), t, 1, cv2.LINE_AA)
                cv2.line(im, (c, b), (a, d), t, 1, cv2.LINE_AA)
            continue
        if mobiliar:
            quarto, marcas = z.copy(), np.zeros(dentro.shape, np.uint8)
            mobiliar(r, quarto, marcas, k, dentro)
            z[dentro] = quarto[dentro]
            moveis[b:d, a:c][dentro] = marcas[dentro]
            continue
        if r.random() < 0.12:
            continue
        # móveis: quase todos encostados na parede, como numa planta de verdade
        w, h = (c - a), (d - b)
        quarto = z.copy()
        postos = []
        for _ in range(int(r.integers(2, 10))):
            fw, fh = r.uniform(350, 2100) * k, r.uniform(350, 1500) * k
            if r.random() < .5:
                fw, fh = fh, fw
            fw, fh = min(fw, w * .8), min(fh, h * .8)
            px, py = r.uniform(0, w - fw), r.uniform(0, h - fh)
            e = 60 * k
            lado = r.integers(5)
            px, py = (e if lado == 0 else w - fw - e if lado == 1 else px), (e if lado == 2 else h - fh - e if lado == 3 else py)
            livre = all(px + fw <= u or px >= u + p or py + fh <= v or py >= v + q for u, v, p, q in postos)
            if livre or r.random() < .1:  # de vez em quando um em cima do outro, como almofada e tapete
                postos.append((px, py, fw, fh))
                movel(r, quarto, px, py, px + fw, py + fh, k)
        z[dentro] = quarto[dentro]

    # paredes
    m = np.zeros((TELA, TELA), np.uint8)
    for d, linha, ini, fim, esp in paredes:
        p0, p1, q0, q1 = ini - esp / 2, fim + esp / 2, linha - esp / 2, linha + esp / 2
        if d:
            p0, p1, q0, q1 = q0, q1, p0, p1
        # d deitado: a linha é y. A grade foi transposta, então "ini/fim" correm em x.
        x0, x1, y0, y1 = (q0, q1, p0, p1)
        cv2.rectangle(m, (int(round(X(x0))), int(round(Y(y0)))), (int(round(X(x1))) - 1, int(round(Y(y1))) - 1), 1, -1)
    estilo = r.choice(['cheia', 'contorno', 'hachura'], p=[.78, .14, .08])
    tinta = cor(r, 0, 60, 6) if r.random() < .5 else cor(r, 40, 150, 14)
    cheia = m > 0
    if estilo == 'cheia':
        if r.random() < .4:  # filete claro em volta, como em planta de folheto
            fora = cv2.dilate(m, np.ones((3, 3), np.uint8), iterations=int(r.integers(1, 3))) > 0
            im[fora] = cor(r, 225, 255, 4)
        im[cheia] = tinta
        if r.random() < .3:
            im[cheia] += ruido(r, TELA, TELA, 2)[cheia][:, None] * 5
    else:
        im[cheia] = cor(r, 200, 255, 8)
        if estilo == 'hachura':
            i, j = np.indices((TELA, TELA))
            im[cheia & ((i + j) % int(r.integers(5, 10)) == 0)] = tinta
        cs, _ = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
        cv2.drawContours(im, cs, -1, cor(r, 0, 70, 4), int(r.integers(1, 3)))
    mapa[cheia] = PAREDE

    # portas e janelas
    modo_porta = r.choice(['giro', 'correr', 'vazio', 'batente', 'barra'], p=[.36, .14, .12, .26, .12])
    modo_janela = int(r.integers(5))
    traco = cor(r, 0, 110, 6)
    for tipo, d, linha, ini, fim, esp, *entrada in vaos:
        x0, x1, y0, y1 = (ini, fim, linha - esp / 2, linha + esp / 2) if d else (linha - esp / 2, linha + esp / 2, ini, fim)
        a, b, c, e = int(round(X(x0))), int(round(Y(y0))), int(round(X(x1))), int(round(Y(y1)))
        if c - a < 2 or e - b < 2:
            continue
        mapa[b:e, a:c] = {VIDRO: PORTA, GUARDA_CORPO: JANELA}.get(tipo, tipo)

        def L(t0, s0, t1, s1, co, g=1):
            """Traço dentro do vão: t ao longo da parede, s de um lado ao outro dela (0 a 1)."""
            p, q = ((a + t0 * (c - a), b + s0 * (e - b)), (a + t1 * (c - a), b + s1 * (e - b))) if d else ((a + s0 * (c - a), b + t0 * (e - b)), (a + s1 * (c - a), b + t1 * (e - b)))
            cv2.line(im, tuple(int(round(v)) for v in p), tuple(int(round(v)) for v in q), co, g, cv2.LINE_AA)

        if tipo == PORTA:
            modo = modo_porta if r.random() < .8 else r.choice(['giro', 'correr', 'vazio', 'batente', 'barra'])
            if entrada and r.random() < .5:  # a entrada costuma ser só a soleira, com ou sem batente
                modo = r.choice(['vazio', 'batente'])
            im[b:e, a:c] = cor(r, 170, 255, 10) if not simples else papel
            if r.random() < (.6 if entrada else .4):  # soleira de granito
                im[b:e, a:c] += r.normal(0, r.uniform(6, 28), (e - b, c - a, 1))
            comp, lado = (c - a if d else e - b), (1 if r.random() < .5 else -1)
            ponta = r.random() < .5
            folha = traco if r.random() < .5 or simples else cor(r, 225, 255, 4)
            if modo in ('giro', 'batente'):
                gx, gy = ((a if ponta else c), (e if lado > 0 else b)) if d else ((c if lado > 0 else a), (b if ponta else e))
                aberta = r.uniform(.8, 1) * math.pi / 2 if modo == 'giro' else 0
                ao = np.array([1 if ponta else -1, 0] if d else [0, 1 if ponta else -1], np.float64)
                la = np.array([0, lado] if d else [lado, 0], np.float64)
                q = lambda t: tuple(int(round(v)) for v in np.array([gx, gy]) + comp * (math.cos(t) * ao + math.sin(t) * la))
                cv2.line(im, (gx, gy), q(aberta), folha, int(r.integers(1, 4)), cv2.LINE_AA)
                if modo == 'giro' and r.random() < .85:
                    cv2.polylines(im, [np.array([q(t) for t in np.linspace(0, aberta, 14)])], False, traco, 1, cv2.LINE_AA)
            elif modo == 'correr':
                L(0, .35, .55, .35, folha, 2)
                L(.45, .65, 1, .65, folha, 2)
            elif modo == 'barra':  # folha de correr escura, por dentro, ao lado da parede
                g = max(2, int(45 * k))
                fora = (e - b if d else c - a) / 2 + g * r.uniform(1, 2.5)
                desvio = comp * r.uniform(-.9, .9)
                cx, cy = (a + c) / 2, (b + e) / 2
                p, q = ((cx + desvio - comp / 2, cy + lado * fora), (cx + desvio + comp / 2, cy + lado * fora)) if d else ((cx + lado * fora, cy + desvio - comp / 2), (cx + lado * fora, cy + desvio + comp / 2))
                p, q = (tuple(int(round(v)) for v in t) for t in (p, q))
                cv2.line(im, p, q, cor(r, 215, 255, 4), g + 2)
                cv2.line(im, p, q, traco if r.random() < .6 else cor(r, 190, 250, 4), g)
            if entrada and r.random() < .35:  # soleira com um filete de cada lado
                L(0, 0, 1, 0, cor(r, 90, 220))
                L(0, 1, 1, 1, cor(r, 90, 220))
            if entrada and r.random() < .5:  # seta que aponta a entrada
                sentido = 1 if entrada[1] else -1
                n = np.array([0, sentido] if d else [sentido, 0])
                centro = np.array([(a + c) / 2, (b + e) / 2]) - n * ((e - b if d else c - a) / 2 + 6)
                rabo = tuple(int(v) for v in centro - n * r.uniform(12, 26))
                cv2.arrowedLine(im, rabo, tuple(int(v) for v in centro), (40, 40, 190) if r.random() < .7 else traco, int(r.integers(2, 6)), tipLength=.5)
            if modo == 'batente' or r.random() < .2:
                L(0, 0, 0, 1, cor(r, 215, 255, 4), 2)
                L(1, 0, 1, 1, cor(r, 215, 255, 4), 2)
        elif tipo == GUARDA_CORPO:
            im[b:e, a:c] = cor(r, 200, 255, 6)
            for s in (0, r.uniform(.3, .7), 1):
                L(0, s, 1, s, cor(r, 60, 210))
            if r.random() < .6:  # montantes
                n = max(3, int((fim - ini) / r.uniform(80, 500)))
                for t in range(n):
                    L(t / n, .15, t / n, .85, cor(r, 110, 200))
        else:
            im[b:e, a:c] = cor(r, 175, 255, 12) if r.random() < .75 else (r.uniform(200, 255), r.uniform(180, 230), r.uniform(120, 200))
            if modo_janela == 0:
                for s in (0, .5, 1):
                    L(0, s, 1, s, traco)
            elif modo_janela == 1:
                for s in (0, .33, .66, 1):
                    L(0, s, 1, s, traco)
            elif modo_janela == 2:
                L(0, .35, .52, .35, traco, 2)
                L(.48, .6, 1, .6, traco, 2)
                L(0, 1, 1, 1, cor(r, 150, 230))
            elif modo_janela == 3:
                L(0, .5, 1, .5, traco, 1)
            else:
                cv2.rectangle(im, (a, b), (c, e), traco, 1, cv2.LINE_AA)
                L(.5, 0, .5, 1, traco)

    # textos, cotas e enfeites por cima
    tint = cor(r, 0, 80, 5)
    alt = r.uniform(8, 13)
    for i in np.unique(grade):
        if i and r.random() < .85:
            ys, xs = np.nonzero(grade == i)
            x0, x1, y0, y1 = X(xs.min() * CELULA), X(xs.max() * CELULA), Y(ys.min() * CELULA), Y(ys.max() * CELULA)
            texto(r, im, str(r.choice(NOMES)), r.uniform(.35, .65) * (x1 - x0) + x0, r.uniform(.35, .65) * (y1 - y0) + y0, alt, tint)
            medida = lambda: (f'{r.uniform(.8, 5):.2f}' if r.random() < .6 else str(int(r.uniform(80, 500))))
            if r.random() < .7:
                texto(r, im, medida(), (x0 + x1) / 2, y1 - 14, alt * .9, tint)
                texto(r, im, medida(), x0 + 14, (y0 + y1) / 2, alt * .9, tint, 1)
            if r.random() < .15:  # tracejado de projeção
                for t in range(int(x0), int(x1), 8):
                    cv2.line(im, (t, int(y0 + 14)), (t + 4, int(y0 + 14)), tint, 1)
    if r.random() < .3:  # linhas de cota por fora
        y, x = Y(H) + r.uniform(5, 25), X(0) - r.uniform(5, 25)
        cv2.line(im, (int(X(0)), int(y)), (int(X(W)), int(y)), tint, 1, cv2.LINE_AA)
        cv2.line(im, (int(x), int(Y(0))), (int(x), int(Y(H))), tint, 1, cv2.LINE_AA)
        for t in r.uniform(0, 1, 4):
            cv2.line(im, (int(X(W * t)) - 4, int(y) + 4), (int(X(W * t)) + 4, int(y) - 4), tint, 1, cv2.LINE_AA)
    if r.random() < .25:  # faixa de título, como em folheto
        y = int(TELA * r.uniform(.93, .98))
        im[y:] = cor(r, 0, 200, 20)
        texto(r, im, f'{r.integers(1, 4)} DORMS. {r.uniform(25, 90):.2f}M2', TELA / 2, y - 14, 20, tint)
    if mobiliar:
        moveis[mapa > 0] = 0
        return np.clip(im, 0, 255), mapa, moveis
    return np.clip(im, 0, 255), mapa


# --- a foto ---

def fotografar(r, im, mapa, lado):
    """Gira, entorta, sombreia e estraga a imagem como uma foto de celular. A resposta acompanha."""
    limpa = r.random() < 0.35  # imagem baixada da internet, sem foto
    giro = r.choice([0, 90, 180, 270]) + (0 if limpa else r.normal(0, 4))
    zoom = r.uniform(.92, 1.08) if limpa else r.uniform(.72, 1.1)
    c = math.cos(math.radians(giro)) * zoom
    s = math.sin(math.radians(giro)) * zoom
    q = np.array([[-1, -1], [1, -1], [1, 1], [-1, 1]], np.float32)
    destino = q @ np.array([[c, s], [-s, c]], np.float32)
    if not limpa:
        destino = destino * (1 + r.normal(0, .045, (4, 1))) + r.normal(0, .035, (4, 2)) + r.normal(0, .04, (1, 2))
    if r.random() < .5:
        destino[:, 0] *= -1
    destino = ((destino + 1) / 2 * lado).astype(np.float32)
    origem = ((q + 1) / 2 * TELA).astype(np.float32)
    M = cv2.getPerspectiveTransform(destino, origem)
    y, x = np.mgrid[0:lado, 0:lado].astype(np.float32)
    p = np.stack([x, y, np.ones_like(x)], -1) @ M.T.astype(np.float32)
    mx, my = p[..., 0] / p[..., 2], p[..., 1] / p[..., 2]
    if not limpa and r.random() < .6:  # papel ondulado
        a, f, g = r.uniform(1, 9), r.uniform(.5, 1.4), r.uniform(0, 6.3)
        onda = a * np.sin(mx / TELA * 2 * math.pi * f + g)
        my = my + onda
    im = cv2.remap(im.astype(np.float32), mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(-1e5, -1e5, -1e5))
    mapa = cv2.remap(mapa, mx, my, cv2.INTER_NEAREST, borderValue=0)
    vazio = im[..., 0] < 0
    mesa = np.ones_like(im) * (im[~vazio].max(0) if r.random() < .5 else np.array(cor(r, 5, 240, 30)))
    if r.random() < .5:
        mesa += ruido(r, lado, lado, 20)[..., None] * 25
    im[vazio] = mesa[vazio]
    if not limpa:
        luz = 1 + ruido(r, lado, lado, lado / r.uniform(1.5, 4)) * r.uniform(.03, .2)
        gx, gy = r.normal(0, .18, 2)
        luz += gx * (x / lado - .5) + gy * (y / lado - .5)
        if r.random() < .3:  # sombra de mão ou de celular
            sombra = np.ones((lado, lado), np.float32)
            pts = (r.uniform(-.2, 1.2, (4, 2)) * lado).astype(np.int32)
            cv2.fillConvexPoly(sombra, cv2.convexHull(pts), r.uniform(.45, .85))
            luz *= cv2.GaussianBlur(sombra, (0, 0), r.uniform(5, 30))
        im = im * luz[..., None] * r.uniform(.6, 1.08) * (1 + r.normal(0, .05, 3))
        im = im + r.uniform(0, 25)
    if r.random() < .5:
        im = cv2.GaussianBlur(im, (0, 0), r.uniform(.3, 1.3))
    im = im + r.normal(0, r.uniform(0, 5), im.shape)
    im = np.clip(im, 0, 255).astype(np.uint8)
    if r.random() < .08:
        im = np.repeat(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)[..., None], 3, -1)
    if r.random() < .6:
        im = cv2.imdecode(cv2.imencode('.jpg', im, [cv2.IMWRITE_JPEG_QUALITY, int(r.integers(35, 95))])[1], cv2.IMREAD_COLOR)
    return im, mapa


def exemplo(semente, lado=768):
    global TELA
    r = np.random.default_rng(semente)
    TELA = int(r.choice([768, 960, 1152]))  # traços e letras finos ou grossos em relação à planta
    return fotografar(r, *desenhar(r), lado)


CORES = np.array([[0, 0, 0], [40, 90, 240], [70, 190, 60], [230, 140, 40]], np.uint8)


def pintar(im, mapa):
    """A imagem com paredes em laranja, portas em verde e janelas em azul."""
    s = im.copy()
    s[mapa > 0] = (im[mapa > 0] * .35 + CORES[mapa[mapa > 0]] * .65).astype(np.uint8)
    return s


if __name__ == '__main__':
    import sys, time
    t = time.time()
    pares = [exemplo(i) for i in range(12)]
    print(f'{(time.time() - t) / 12 * 1000:.0f} ms por planta')
    linhas = [np.hstack([a if v == 0 else pintar(a, b) for a, b in pares[i:i + 4] for v in (0, 1)]) for i in range(0, 12, 4)]
    cv2.imwrite(sys.argv[1], cv2.resize(np.vstack(linhas), None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA))
