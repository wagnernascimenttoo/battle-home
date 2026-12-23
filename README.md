# Battle Home

**Laser tag em realidade aumentada direto no navegador do celular.** Sem colete, sem sensor, sem app de loja: a câmera vira a mira, o celular vira o blaster e a sua casa vira a arena.

![Telas do Battle Home: início, sala, escaneamento, partida e modo solo](docs/screenshots.jpg)

![Desert Eagle em primeira pessoa, zumbis e drones 3D](docs/v0.2.jpg)

> Protótipo jogável (v0.2). Feito como PWA: abre por um link e pode ser instalado na tela inicial do Android e do iPhone.

---

## O jogo

Battle Home é um jogo de tiro em AR para ser jogado **em grupo, no mesmo espaço físico**. Cada jogador aponta o celular para os adversários de verdade e aperta o gatilho. Uma IA no próprio aparelho detecta a pessoa na mira, reconhece **qual jogador** ela é pela roupa e o servidor registra o acerto na hora.

Também dá para jogar sozinho: drones hostis surgem ao seu redor, em 360°, e você precisa girar o corpo para encontrá-los antes que eles carreguem o ataque.

### Modos

| Modo | Jogadores | Como se vence |
|---|---|---|
| **Solo: drones** | 1 | Sobreviver ao máximo de ondas. A cada 5 ondas aparece um chefe |
| **Solo: zumbis** | 1 | Sobreviver às hordas. Tiro na cabeça vale dano crítico. Chefe a cada 5 ondas |
| **Todos contra todos** | 2 a 4 | Primeiro a 10 eliminações, ou quem tiver mais ao fim de 5 minutos |
| **Equipes (Alfa × Bravo)** | 2 a 6 (até 3v3) | Primeiro time a 15 eliminações, sem fogo amigo |

### Como jogar com amigos

1. Todos abrem o mesmo link no celular.
2. Um jogador toca em **Criar sala** e recebe um **código de 4 letras**.
3. Os outros digitam o código em **Entrar**.
4. **Escaneamento:** cada jogador é escaneado de frente e de costas (aponte a câmera, e o jogo captura sozinho quando a imagem está boa). É assim que o jogo aprende a diferenciar quem é quem.
5. O anfitrião toca em **Iniciar**. Mire e atire.

Ao levar dano, a tela avisa quem acertou você. Ao ser eliminado, você volta em 5 segundos com 2 segundos de proteção.

### Arsenal

As moedas são ganhas jogando: por partida, por eliminação, por vitória e por onda sobrevivida no solo.

| Arma | Categoria | Dano | Cadência | Pente | Preço |
|---|---|---|---|---|---|
| Faísca P9 | Pistola | 25 | 200/min | 12 | grátis |
| Enxame S30 | Submetralhadora (automática) | 12 | 600/min | 30 | ◆ 400 |
| Trovão X2 | Escopeta (mira larga, perde dano à distância) | 60 | 70/min | 6 | ◆ 700 |
| Lança R7 | Fuzil (mira precisa) | 34 | 273/min | 20 | ◆ 900 |

### Mover a mira segurando o tiro

Segure o botão de atirar e arraste o mesmo dedo: a mira anda pela tela e o tiro sai onde ela estiver. Puxar para cima leva os tiros do corpo para a cabeça. Ao soltar, ela espera um instante (para toques seguidos) e volta ao centro. Como a imagem é a câmera real, o dedo não gira a visão: para virar, mexa o celular. A sensibilidade fica em **Ajustes**, e 0% desliga.

Segurar também repete o tiro das armas que não são automáticas, 25% mais devagar do que tocando no ritmo certo.

### Granadas e medidor de distância

São 3 granadas por onda no solo e 3 por partida com amigos. Toque rápido no botão arremessa na hora. Segurar mostra a linha do arremesso e a área da explosão: mexa o celular (ou o dedo) para escolher o ponto e solte para arremessar. Soltar sobre o **X** guarda a granada. Com a mira em um inimigo, a granada vai até ele, e nos drones explode no ar.

O dano segue a curva da granada do CS, com o raio reduzido para caber em casa: até 4,4 m no solo (menos em cômodo pequeno) e 3,0 m com amigos. A granada não fere quem a jogou nem aliados.

Sob a mira aparece a distância do alvo. Nos inimigos virtuais ela é exata. Em pessoas (tamanho do tronco na câmera) e no chão (inclinação do celular, supondo 1,5 m de altura, ou 1,1 m sentado) é uma estimativa, marcada com "≈".

### Chão livre (modos solo)

Antes de jogar, você mostra ao jogo onde há piso: mire onde o chão acaba (na frente do sofá, da mesa, da parede), segure o botão e gire devagar, contornando. Os inimigos só existem dentro da área verde, então ninguém sobe em móvel nem atravessa parede. Escolha **Em pé** ou **Sentado**, porque a distância é calculada pela altura do celular. A marcação vale para as próximas partidas enquanto você não mudar de lugar. Quem pula esse passo joga num círculo de 2,4 m, sem nenhuma garantia sobre os móveis.

### Inimigos do modo solo

| Drone | Comportamento |
|---|---|
| **Batedor** | Rápido e frágil, chega perto depressa |
| **Atirador** | Fica a distância e ataca com frequência |
| **Blindado** | Lento e resistente, ataque pesado |
| **Colosso** (chefe) | Aparece a cada 5 ondas, com escolta |

Os drones carregam o ataque antes de disparar: o olho fica vermelho e uma mira a laser aponta para você. Um tiro forte ou no olho durante a carga cancela o disparo. Os zumbis saem do chão, cercam e atacam por turnos; um tiro forte interrompe o bote. As setas na borda da tela mostram onde estão os que você não está vendo.

---

## Segurança

- **Somente maiores de 18 anos.** O aviso é obrigatório na primeira abertura.
- **Epilepsia fotossensível:** existe a opção **Reduzir flashes**, que troca os clarões por uma borda suave. A vibração também pode ser desligada.
- Jogue apenas em **local privado e livre de obstáculos**. Nunca em vias públicas.
- **Nunca aponte o celular para quem não está jogando.** Um celular apontado pode ser confundido com uma arma.
- **Privacidade:** a imagem da câmera é processada só no aparelho. Ao servidor vai apenas um resumo numérico das cores da roupa, nunca fotos ou vídeo.

---

## Como funciona (técnico)

| Parte | Implementação |
|---|---|
| App | PWA com Vite, JavaScript puro, three.js (arma, drones e zumbis em 3D), Canvas 2D para o HUD, WebAudio (sons sintetizados e o disparo gravado da Desert Eagle) |
| Detecção de pessoas | [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker/web_js) (modelo *lite*), até 4 pessoas, num Web Worker e na CPU, para não disputar com o desenho do jogo. Exige `OffscreenCanvas` (Chrome, ou Safari 16.4+) |
| Botão de mira | Zoom digital por arma (`aim.js`): câmera, 3D e IA usam o mesmo fator |
| Mira no solo | Giroscópio. Sem ele (ex.: Galaxy A14 4G), o movimento da imagem da câmera faz o papel, corrigido por acelerômetro e bússola (`flow.js`, `orientation.js`) |
| Fluidez | O jogo mede os quadros e ajusta a resolução sozinho (`quality.js`). Em Ajustes dá para fixar o nível e mostrar os quadros por segundo |
| Quem foi atingido | No escaneamento, o tronco de cada jogador vira um histograma de cor HSV de 28 faixas. No disparo, o celular envia o histograma do que está sob a mira. **O servidor** compara com as assinaturas e decide o alvo (coeficiente de Bhattacharyya, com nota mínima e margem sobre o segundo colocado) |
| Multijogador | Servidor Node.js + WebSocket (`ws`), autoritativo, com reconexão automática na mesma sala |
| Anti-trapaça (básico) | O servidor controla cadência, munição, recarga, vida, proteção de respawn e a escolha do alvo, e limita mensagens por segundo |
| Modo solo | Giroscópio 3DOF (`DeviceOrientation`) projetando os inimigos na imagem da câmera. No computador, arraste o mouse para olhar |
| Offline | Service worker guarda o app, a IA e o modelo depois do primeiro acesso |

### Estrutura

```
shared/rules.js       armas, modos e assinatura de cor (usado no cliente e no servidor)
server/game.js        salas e partidas: a autoridade do jogo, sem I/O e com testes
server/server.js      HTTP estático + WebSocket
client/src/vision.js  IA de pose e assinatura (vision.worker.js, pose.js)
client/src/scanner.js escaneamento guiado dos jogadores
client/src/match.js   tela de partida multijogador
client/src/solo.js    modos solo: drones e zumbis
client/src/enemies.js comportamento dos drones e zumbis
client/src/arena.js   chão livre marcado pelo jogador (floorscan.js é a tela), com testes
client/src/waves.js   regras das ondas e do dano, sem tela e com testes
client/src/gl/        3D: palco, armas em primeira pessoa, skins, drones, zumbis
client/src/armory.js  Arsenal: armas e loja de skins
client/src/main.js    interface e fluxo das telas
test/                 testes das regras do servidor
```

---

## Rodar localmente

Requer Node.js 20 ou superior.

```bash
npm install     # também baixa o modelo de IA (~6 MB)
npm run dev     # servidor de jogo :8080 + app com HTTPS :5173
npm test        # testes das regras
```

Para testar no celular, use a mesma rede Wi-Fi e abra `https://IP-DO-COMPUTADOR:5173`. Aceite o aviso de certificado, que é autoassinado: câmera e giroscópio só funcionam com HTTPS.

## Colocar no ar

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/wagnernascimenttoo/battle-home)

O `render.yaml` cria um serviço web gratuito via Docker, com HTTPS e WebSocket. No plano gratuito o serviço dorme após 15 minutos parado, e o primeiro acesso depois disso demora cerca de 1 minuto.

Qualquer host com Docker também serve (Fly.io, Railway, VPS). Sem Docker: `npm run build && npm start` (porta em `PORT`, padrão 8080) atrás de um proxy HTTPS.

---

## Limitações conhecidas

- **Roupas parecidas confundem a identificação.** O jogo avisa no escaneamento quando duas roupas passam de 80% de semelhança. A solução prática são camisetas ou coletes de cores bem diferentes.
- Uma luz muito diferente entre o escaneamento e a partida reduz a precisão.
- O cliente ainda pode forjar um histograma: o anti-trapaça é para jogar com amigos, não para torneios.
- O modo solo usa só rotação (3DOF): andar pela sala não aproxima nem afasta os inimigos, e zumbis atravessam paredes e móveis (o Safari do iPhone não tem WebXR).
- **A granada contra pessoas usa distância estimada.** Só atinge quem a câmera de quem jogou viu no último segundo antes da explosão, e não sabe se há parede no meio.
- As moedas ficam salvas no aparelho. Para loja ou compras de verdade, precisam ir para o servidor, com contas.
- Primeira leitura no Galaxy A14 4G: 24 quadros por segundo no modo zumbi. **Ajustes > Testar desempenho** mede quanto cada parte do jogo custa no aparelho.
- Sem giroscópio, a mira perde precisão diante de parede lisa, no escuro ou andando muito: ela depende do que a câmera vê.

## Próximos passos

- [ ] Medir FPS da IA e latência em aparelhos reais (Android e iPhone)
- [ ] Identificação mais robusta: segmentação + embedding de aparência, com calibração de luz
- [ ] Contas e moedas no servidor
- [ ] Power-ups e acessórios de armas
- [ ] Conferir com trena a distância estimada das pessoas
- [ ] Empacotar para as lojas com Capacitor

## Licença

Código: [MIT](LICENSE). Modelos e sons têm origem e licença próprias: ver [CREDITOS.md](CREDITOS.md).
