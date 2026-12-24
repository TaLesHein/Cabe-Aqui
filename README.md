# Cabe Aqui

Envie a imagem da planta do seu apartamento, risque as paredes por cima e veja tudo em 3D, com móveis planejados em tamanho real. O site mostra o que cabe, o que fica apertado e o que não cabe.

**[Abrir o site](https://taleshein.github.io/Cabe-Aqui/)** · funciona no computador e no celular, sem cadastro. Para ver o 3D na hora, abra um dos exemplos prontos.

![Apartamento em 3D visto de cima, com móveis e medidas](docs/visao-geral.jpg)

## Como funciona

1. **Escala:** você risca uma medida escrita na planta, como 3,92 m, e digita o número. As outras saem dela.
2. **Desenho:** risca paredes e janelas e toca onde ficam as portas e os cômodos.
3. **3D:** o site endireita o que saiu torto, escolhe e posiciona os móveis e monta o apartamento.
4. **Visita:** dá para girar, caminhar por dentro, abrir portas, trocar a arrumação de cada cômodo e baixar tudo num arquivo HTML que abre sem internet.

A imagem da planta não sai do aparelho: não há servidor, e o projeto fica guardado no próprio navegador.

| Desenho sobre a planta | Caminhada | Celular |
| --- | --- | --- |
| ![Paredes, portas e janelas riscadas sobre a planta](docs/desenho.jpg) | ![Sala vista por dentro](docs/caminhar.jpg) | <img src="docs/celular.jpg" alt="O apartamento em 3D no celular" width="180"> |

## Decisões do projeto

**Medidas em milímetros inteiros.** O projeto é um JSON só com paredes, vãos, cômodos e móveis, validado com Zod. Nada é medido na imagem 3D: a cena é uma consequência dos dados.

**Geometria separada da tela.** As regras ficam em `src/model`, em funções puras, sem React nem Three.js. Por isso dá para testar encaixe, circulação e medidas sem abrir o navegador.

**Arrumar os móveis é uma busca.** O site testa muitas combinações de lugares e segue com as melhores (busca em feixe). Uma combinação só vale se nenhum móvel bloquear porta ou janela e se uma pessoa conseguir andar da entrada até cada cômodo. Cozinha e sala abertas uma para a outra são resolvidas juntas.

**Endireitar olhando a planta inteira.** Corrigir uma parede por vez abre buracos nas quinas. O site alinha paredes que deveriam estar na mesma linha, fecha as quinas e desiste do ajuste se ele estragar um cômodo ou uma porta. Medida digitada vale mais que o traço.

**Perspectiva da foto.** Uma planta fotografada de lado é corrigida com uma homografia, calculada a partir dos quatro cantos de um cômodo.

**Fluidez antes de nitidez.** A resolução do 3D cai quando os quadros atrasam e volta quando sobra folga. As sombras não são recalculadas em todo quadro.

**Arquivo que abre sozinho.** O HTML baixado leva o visualizador inteiro dentro dele e é proibido de acessar a rede pela política de segurança da página.

## Tecnologias

TypeScript, React, Three.js com React Three Fiber, Zustand, Zod, Vite e Vitest. O GitHub Actions roda os testes a cada push na `main` e só publica se passarem.

## Rodar no seu computador

Precisa do Node 22 ou mais novo.

```bash
npm install
npm run dev
```

| Comando | O que faz |
| --- | --- |
| `npm run dev:celular` | abre também para o celular, na mesma rede Wi-Fi |
| `npm test` | roda os testes |
| `npm run build` | confere os tipos e gera o site em `dist` |

## Organização

```
src/model     medidas, geometria, arrumação dos móveis e ajuste das paredes
src/scene     a cena 3D, a câmera e a caminhada
src/ui        as telas: envio, desenho e painel
src/reader    a imagem da planta e a escala
src/storage   o projeto guardado no navegador
src/visit     o arquivo HTML que a pessoa baixa
```

## Limites

- **O desenho ainda é manual.** A leitura automática da planta por IA é a próxima etapa.
- Os móveis são modelos padrão, com medidas reais, e não de uma marca. A pessoa troca a arrumação do cômodo, mas não arrasta peça por peça.
- Um projeto por vez, guardado só no navegador em que foi feito.
- É um estudo de espaço. Antes de comprar ou mandar fazer um móvel, meça o lugar.
