# Cabe Aqui

Envie a imagem da planta do seu apartamento, deixe a IA achar as paredes e os móveis e veja tudo em 3D, com móveis planejados em tamanho real. O site mostra o que cabe, o que fica apertado e o que não cabe.

**[Abrir o site](https://taleshein.github.io/Cabe-Aqui/)** · funciona no computador e no celular, sem cadastro. Para ver o 3D na hora, abra um dos exemplos prontos.

![Apartamento em 3D visto de cima, com móveis e medidas](docs/visao-geral.jpg)

## Como funciona

1. **Leitura:** uma IA acha paredes, portas e janelas na foto, e outra acha os móveis desenhados. Elas rodam no seu aparelho. Quem preferir desenha tudo à mão.
2. **Conferência:** você risca uma medida escrita na planta, como 3,92 m, digita o número, e as outras saem dela. Depois corrige o que a IA errou.
3. **3D:** o site endireita o que saiu torto, põe os móveis onde a planta os mostra, arruma sozinho os cômodos em que não achou nenhum e monta o apartamento.
4. **Visita:** dá para girar, caminhar por dentro, abrir portas, trocar a arrumação de cada cômodo e baixar tudo num arquivo HTML que abre sem internet.

A imagem da planta não sai do aparelho: não há servidor, e o projeto fica guardado no próprio navegador.

| Conferência da leitura | Caminhada | Celular |
| --- | --- | --- |
| ![Paredes, portas e janelas que a IA achou, por cima da planta](docs/desenho.jpg) | ![Sala vista por dentro](docs/caminhar.jpg) | <img src="docs/celular.jpg" alt="O apartamento em 3D no celular" width="180"> |

## Decisões do projeto

**Medidas em milímetros inteiros.** O projeto é um JSON só com paredes, vãos, cômodos e móveis, validado com Zod. Nada é medido na imagem 3D: a cena é uma consequência dos dados.

**Geometria separada da tela.** As regras ficam em `src/model`, em funções puras, sem React nem Three.js. Por isso dá para testar encaixe, circulação e medidas sem abrir o navegador.

**Arrumar os móveis é uma busca.** O site testa muitas combinações de lugares e segue com as melhores (busca em feixe). Uma combinação só vale se nenhum móvel bloquear porta ou janela e se uma pessoa conseguir andar da entrada até cada cômodo. Cozinha e sala abertas uma para a outra são resolvidas juntas.

**Endireitar olhando a planta inteira.** Corrigir uma parede por vez abre buracos nas quinas. O site alinha paredes que deveriam estar na mesma linha, fecha as quinas e desiste do ajuste se ele estragar um cômodo ou uma porta. Medida digitada vale mais que o traço.

**Uma IA treinada do zero, só para ler plantas.** É uma rede pequena (U-Net, 3,4 milhões de parâmetros, 7 MB), treinada numa placa de vídeo comum com plantas inventadas por um gerador próprio, sem usar plantas de terceiros. Ela roda no navegador, sem servidor nem custo por uso. O código do treino está em `ia/`.

**Os móveis vêm depois das paredes.** Com as paredes lidas, a foto é endireitada e posta sempre em escala parecida, e uma cama passa a ocupar os mesmos pontos em qualquer planta. A segunda rede partiu dos pesos da primeira. A posição de cada móvel fica guardada na foto, não em milímetros: se a pessoa muda a escala, ele continua no lugar certo. No 3D entram modelos padrão, no lugar e no tamanho do desenho, dentro de medidas que existem de verdade.

**A IA só enxerga; quem monta é a geometria.** A rede pinta cada ponto da foto como parede, porta, janela ou fundo. Transformar essa pintura em paredes retas, fechar quinas e descartar manchas soltas é código comum, com testes.

**Perspectiva da foto.** Numa foto torta, paredes paralelas se encontram num ponto distante. A direção delas revela a inclinação da folha, e uma homografia corrige. No desenho à mão, a pessoa marca os quatro cantos de um cômodo.

**Fluidez antes de nitidez.** A resolução do 3D cai quando os quadros atrasam e volta quando sobra folga. As sombras não são recalculadas em todo quadro.

**Arquivo que abre sozinho.** O HTML baixado leva o visualizador inteiro dentro dele e é proibido de acessar a rede pela política de segurança da página.

## Tecnologias

TypeScript, React, Three.js com React Three Fiber, Zustand, Zod, Vite e Vitest. A IA foi treinada em Python com PyTorch e roda no navegador com ONNX Runtime Web. O GitHub Actions roda os testes a cada push na `main` e só publica se passarem.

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
src/reader    a imagem da planta, a leitura por IA e a escala
src/storage   o projeto guardado no navegador
src/visit     o arquivo HTML que a pessoa baixa
ia            o gerador de plantas e o treino da IA, em Python
```

## Limites

- **A IA erra, e por isso existe a conferência.** Ela não lê textos: o tipo de cada cômodo é um palpite, e a escala vem da medida que a pessoa digita. Paredes inclinadas são desenhadas à mão.
- Os móveis são modelos padrão, com medidas reais, e não de uma marca. A pessoa troca a arrumação do cômodo, mas não arrasta peça por peça.
- Um projeto por vez, guardado só no navegador em que foi feito.
- É um estudo de espaço. Antes de comprar ou mandar fazer um móvel, meça o lugar.
