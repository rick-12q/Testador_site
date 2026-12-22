# SiteAudit Studio

Ferramenta local que recebe a página inicial de um site, encontra as outras páginas sozinha, testa todas e gera o prompt para uma IA corrigir só o que foi observado.

## Instalação

Precisa do Node.js 20.19 ou mais novo.

**No Windows:** dê dois cliques em `iniciar.bat`. Ele instala o que falta, liga o servidor em segundo plano, abre o navegador e se fecha. Para desligar, use **Encerrar** no menu do painel. Se algo falhar, os detalhes ficam em `data/servidor.log`.

Pelo terminal:

```bash
npm install
npx playwright install chromium
npm start
```

Abra http://127.0.0.1:3333. Se o Chromium não for instalado, a ferramenta usa o Google Chrome ou o Microsoft Edge do computador.

Para mexer no código, use `npm run dev` e abra http://127.0.0.1:5173.

## Como as páginas são encontradas

1. Links da página inicial e, em seguida, de cada página visitada, inclusive os criados por JavaScript.
2. `robots.txt` e `sitemap.xml`, com índices de sitemap e arquivos `.gz`.
3. Rotas com `#/`, usadas por alguns sites de página única.

Quando o site tem mais páginas do que o limite, cada modelo de página é testado antes de repetir modelos: 500 produtos não tiram a vez da página de contato. As que ficaram de fora aparecem na aba Páginas. Links de sair, excluir e adicionar ao carrinho nunca são abertos.

O teste fica dentro da pasta do endereço informado: `usuario.github.io/Site/index.html` testa só `/Site/`, sem entrar em outros sites do mesmo domínio. Para ampliar, marque "Incluir o domínio todo".

Todas as páginas (até 500) passam por todos os testes, menos o Lighthouse, que é demorado e avalia até 10, uma de cada tipo. Para ter a nota de outra página, use "Retestar só esta".

## O que é verificado

- **Desempenho, SEO e boas práticas:** Lighthouse, imagens pesadas, títulos, descrições, h1, dados estruturados, prévia de compartilhamento, páginas repetidas ou sem link.
- **Acessibilidade:** axe-core (WCAG 2.2 A e AA) em todas as páginas.
- **Cores:** contraste de cada combinação de texto e fundo, cor mais próxima que passa, contraste dos campos de formulário e simulação de daltonismo e baixa visão.
- **Responsividade:** rolagem lateral em seis larguras, com o elemento que a causa, e textos pequenos no celular.
- **Estabilidade:** erros de JavaScript, console, arquivos e imagens que não carregam, páginas com erro.
- **Links:** internos, externos e âncoras.
- **Segurança:** HTTPS, certificado, cabeçalhos, cookies, conteúdo misto e arquivos internos expostos.

## O que dá para fazer com o resultado

- Gerar prompt de um problema ou de vários, já com páginas, seletores e HTML.
- Retestar o site ou só uma página e ver o que foi corrigido, o que é novo e o que continua.
- Exportar PDF, HTML em arquivo único (para publicar), CSV, JSON e Markdown.
- Simular dez aparelhos, girar a tela, fotografar a página ou abrir uma janela real com aquele aparelho.
- Organizar projetos em pastas, editar, mover e excluir.

## Dados

Tudo fica na pasta `data/`, que não vai para o Git. Faça backup dela para preservar o histórico.

| Variável | Uso |
| --- | --- |
| `PORT` | Porta do servidor (padrão 3333) |
| `SITEAUDIT_DATA` | Outra pasta para os dados |
| `SITEAUDIT_CHROME` | Caminho de um navegador específico |

## Limites

São testes automáticos: não substituem um teste de invasão nem a avaliação com pessoas e leitores de tela. Áreas com login não são testadas. Páginas que só abrem por botão, sem link nem sitemap, não são encontradas. As notas do Lighthouse variam com a rede e o computador.

## Testes

`npm test` sobe um site com defeitos conhecidos e confere se cada um é encontrado.

## Código

- `server/lib/discovery.js`: descoberta das páginas
- `server/lib/audit.js`: execução do teste
- `server/lib/issues.js`: regras e textos dos problemas
- `server/lib/prompt.js`: prompt de correção
- `server/lib/report.js`: PDF, HTML e CSV
- `src/views`: telas da interface
