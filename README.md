# Descomplicando o Bottlerocket

Slides interativos da talk **Descomplicando o Bottlerocket: nodes otimizados para containers na AWS**
(live de 24 horas da LinuxTips), com enquete ao vivo: o público vota pelo celular e a pizza no slide
se atualiza em tempo real.

A demo do Brupop (cluster EKS, Karpenter e Makefile) fica em outro repositório:
[gersontpc/linuxtips-br-live](https://github.com/gersontpc/linuxtips-br-live).

## Como rodar

Precisa só do Docker com o Compose. O `docker-compose.yml` sobe a apresentação e um Redis, onde
ficam os votos.

```bash
docker compose up -d --build
```

- Slides: http://localhost:3000/
- Votação (público): http://localhost:3000/votar/nos, `/votar/bottlerocket` e `/votar/funciona`
- Todas as enquetes numa página só: http://localhost:3000/votar

O token de admin padrão é `local`; veja [ADMIN_TOKEN](#admin_token) no fim deste arquivo.

Outros comandos:

```bash
docker compose logs -f app    # logs da apresentação
docker compose down           # para tudo (os votos continuam no volume redis-data)
docker compose down -v        # para tudo e apaga os votos
```

Depois de editar os slides (`public/`), rode `docker compose up -d --build` de novo para gerar a
imagem com as mudanças.

## Expondo a votação para quem está na live

O público precisa de uma URL pública para a rota `/votar`. O caminho mais simples é um túnel:

```bash
docker compose up -d --build
cloudflared tunnel --url http://localhost:3000   # Cloudflare Tunnel, sem conta
```

Abra os slides **pela URL pública** (ex.: `https://xxxx.trycloudflare.com/`): o QR code e o link do
slide da enquete usam a origem da página. Se preferir abrir os slides em `localhost`, informe a URL
pública:

```bash
PUBLIC_URL=https://xxxx.trycloudflare.com docker compose up -d
```

## Atalhos durante a apresentação

| Tecla | Ação |
| --- | --- |
| `→` `Espaço` `PageDown` | próximo slide (funciona com passador) |
| `←` `PageUp` | slide anterior |
| `F` | tela cheia |
| `N` | notas do apresentador |
| `P` | reproduzir / pausar a animação da atualização atômica |
| `Shift+R` | zerar votos da enquete do slide atual (pede o `ADMIN_TOKEN`) |
| `Shift+C` | fechar / reabrir a enquete do slide atual |

Também dá para administrar as enquetes pela API:

```bash
curl -X POST -H 'x-admin-token: local' 'http://localhost:3000/api/admin/reset?poll=nos'   # zera
curl -X POST -H 'x-admin-token: local' 'http://localhost:3000/api/admin/close?poll=nos'   # fecha
curl -X POST -H 'x-admin-token: local' 'http://localhost:3000/api/admin/open?poll=nos'    # reabre
```

## Enquetes

São três, cada uma com URL e QR code próprios:

- `/votar/nos`: "Você se preocupa com os nós onde rodam os seus containers?"
- `/votar/bottlerocket`: "Você já conhece o Bottlerocket?"
- `/votar/funciona`: "Você sabe como ele funciona e qual problema resolve?"

Cada navegador tem um voto por enquete (cookie) e pode trocar de opção enquanto ela estiver aberta.
As perguntas ficam em `POLLS`, no `lib/polls.js`. No Redis, os votos ficam no hash
`br:votes:<enquete>` e as enquetes fechadas no set `br:closed`:

```bash
docker compose exec redis redis-cli HGETALL br:votes:nos
```

## Variáveis de ambiente

Passadas para o `docker compose`:

| Variável | Padrão | Para quê |
| --- | --- | --- |
| `ADMIN_TOKEN` | `local` | habilita zerar, fechar e reabrir enquetes |
| `PUBLIC_URL` | origem da página | URL pública usada no QR code |

## Estrutura

```
docker-compose.yml  apresentação + Redis
Dockerfile          imagem da apresentação
server.js           servidor HTTP + API da enquete + SSE
lib/polls.js        perguntas das enquetes
public/index.html   slides
public/deck.css     estilo (template LinuxTips Black Friday)
public/deck.js      navegação, notas, enquete ao vivo
public/votar.html   página de votação para o celular
public/pie.js       gráfico de pizza em SVG
public/assets/      imagens (fundos, logo, foto)
```

## ADMIN_TOKEN

O `ADMIN_TOKEN` é a senha de quem apresenta: garante que só você mexe nas enquetes, e o público
só vota.

As rotas que zeram, fecham e reabrem enquetes ficam no mesmo servidor que o público acessa pelo
celular. Sem proteção, qualquer pessoa com o link da votação poderia chamar `/api/admin/reset` e
apagar os votos no meio da live. Por isso o servidor só aceita essas ações quando a chamada traz o
token certo. Quando você aperta `Shift+R` ou `Shift+C` no slide, a apresentação pede o token e o
envia junto.

Exemplos de uso na live:

- **zerar** os votos de teste antes de começar;
- **fechar** uma enquete para comentar o resultado final, sem ninguém mudar os números;
- **reabrir** a enquete se mudar de ideia.

> **Observação:** o `ADMIN_TOKEN` não é obrigatório. Slides e votação funcionam sem ele; o token só
> libera zerar, fechar e reabrir enquetes (`Shift+R`, `Shift+C` e `/api/admin/*`). Sem token
> definido, essas ações ficam desligadas para todo mundo. O padrão `local` é fácil de adivinhar:
> ao expor a votação pela internet, use um segredo de verdade, senão qualquer pessoa do público
> pode zerar ou fechar as enquetes.

Para subir com o seu próprio token:

```bash
ADMIN_TOKEN=um-segredo docker compose up -d --build
```
