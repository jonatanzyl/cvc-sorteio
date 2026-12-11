# Sorteio de Times

App estático (HTML, CSS e JS puros, sem build e sem backend) para sortear duplas e quartetos equilibrados por potes.

## Como usar

1. **Formato**: dupla (2 por time) ou quarteto (4 por time). O número de potes é igual ao tamanho do time (dupla: A, B | quarteto: A, B, C, D).
2. **Inscrição**: os 4 potes ficam lado a lado, ocupando a largura toda. O botão **Inscrever nomes** abre uma janela onde você cola a lista (um nome por linha; números como `1.`, `2)` ou `3 -` são removidos e a ordem é mantida). Se a lista tiver linhas só com `A`, `B`, `C` ou `D` (ou `Pote A`), os nomes abaixo vão direto para esse pote; senão ficam na faixa **Sem pote**, de onde você arrasta cada pílula para um pote (ela assume a cor do pote). Arraste também para reordenar ou para devolver à faixa. O botão **Cruzar + e −** (ligado por padrão) divide cada pote ao meio: a metade de cima é **+** e a de baixo é **−**, e os times alternam A+ B− C+ D− / A− B+ C− D+ (dupla: A+ com B−, A− com B+). Desligado, cada time recebe 1 pessoa de cada pote, ao acaso. Com mouse, o ✕ aparece ao passar sobre a pílula; no celular, ↑ ↓ ⇄ ✕ ficam visíveis em cada pílula.
3. **Sorteio**: revelação nome a nome (velocidade ajustável, dá para pular) e botão para copiar o resultado (formatado para WhatsApp).

O sorteio só libera quando não sobra ninguém em "Sem pote", quando todos os potes têm o mesmo tamanho (esse tamanho é o número de times) e, com cruzamento, quando o número de times é par.

## Publicar no seu domínio

Suba estes arquivos e pastas para qualquer hospedagem estática (raiz ou subdiretório):

- `index.html`, `styles.css`, `logic.js`, `app.js`
- `fonts/` (Montserrat, licença OFL, hospedada junto: não depende de Google Fonts)
- `cvc-asset/CVC-vector.svg` (logo)
- `og-image.jpg` (imagem de pré-visualização ao compartilhar o link)

Não precisa subir `tests.js`, `README.md` nem o flyer em `.jpeg` (a imagem de referência pesa 300 KB e não é usada pelo app). Também funciona abrindo `index.html` direto no navegador.

Os dados ficam no `localStorage` do navegador de quem usa (uma tela só). Não há compartilhamento entre dispositivos.

## Identidade visual

Paleta tirada do logo e do flyer: azul-marinho `#243960` / `#14213D`, laranja `#EA5E19`, azul `#0596F9`, verde `#1DAE45`. Cada pote tem uma cor da marca (A laranja, B azul, C verde, D marinho), com texto escuro ou branco para manter contraste de pelo menos 4,5:1. Tipografia: Montserrat (itálico pesado nos títulos, como no flyer). A capa aparece toda vez que a página abre; **Iniciar** retoma de onde você parou.

## Testes da lógica

```
node tests.js
```

`logic.js` é a lógica pura (validação e sorteio com `crypto.getRandomValues`, sem viés de módulo). `tests.js` não é necessário no servidor.
