# SiteAudit Studio

Ferramenta local para auditoria de sites, com dashboard, histórico por projeto, Lighthouse, acessibilidade, verificações de segurança, capturas responsivas e relatórios PDF/HTML.

## Requisitos
- Node.js 20 ou superior
- Google Chrome ou Chromium instalado (Playwright pode instalar Chromium)

## Instalação
```bash
npm install
npx playwright install chromium
npm run dev
```

Abra http://127.0.0.1:5173. A API local roda em http://127.0.0.1:3333.

## Auditorias disponíveis
- Lighthouse: Performance, Accessibility, Best Practices e SEO.
- axe-core: violações WCAG e boas práticas de acessibilidade.
- Segurança observável: HTTPS e cabeçalhos HTTP selecionados.
- Estabilidade: erros JavaScript no navegador e console.
- Estrutura: imagens sem alt, imagens quebradas e links sem nome/href.
- Capturas: desktop, notebook, tablet e dois tamanhos de celular.
- Relatórios em HTML e PDF, com evidências visuais.

## Limitações importantes
Esta ferramenta executa verificações técnicas automatizadas, não um pentest. Não comprova ausência de vulnerabilidades, não testa autenticação/áreas privadas automaticamente e não substitui testes manuais com teclado/leitores de tela. Métricas Lighthouse variam com rede, servidor e ambiente. O PDF usa Chromium local.

Os projetos e relatórios ficam em `server/../data/projects` (pasta `data/projects` na raiz). Faça backup dessa pasta para preservar o histórico.
