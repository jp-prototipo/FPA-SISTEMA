# Radar Legislativo FPA

Site de inteligência legislativa para a Frente Parlamentar da Agropecuária. Cobre a Câmara dos Deputados e o Senado Federal (seletor no menu): votações do agro, partidos, comissões, perfil de cada parlamentar com foto, nuvem de palavras e fidelidade a cada orientação (Governo, Oposição, Maioria, Minoria, partido e FPA) no geral e por tema; radar de orientações por tema; indicação de autores e relatores a partir da descrição de um projeto; e previsão de placar com um modelo que aprende o peso de cada orientação para cada parlamentar.

Tudo vem dos dados abertos oficiais da Câmara. Não há banco de dados nem servidor: a cada deploy, o Netlify roda um script que baixa os dados, calcula os índices e publica arquivos JSON junto com o site.

## Estrutura

```
public/            site (HTML, CSS, JavaScript puros)
  data/            JSON gerados pelo build (não editar à mão)
scripts/
  build-data.mjs   baixa e processa os dados da Câmara
  build-senado.mjs baixa e processa os dados do Senado
  lib/analise.mjs  classificação por tema, fidelidades, modelo de previsão e teste retroativo
  make-fixtures.mjs gera dados fictícios para testar sem internet
config/
  config.json      anos, comissões, palavras-chave e taxonomia de temas do agro
  posicoes-fpa.json posição oficial da FPA por votação, Câmara e Senado (opcional)
  fpa-senadores.json lista de senadores membros da FPA
netlify.toml       build, proxy da API e cabeçalhos
```

## Publicar no Netlify (recomendado: via GitHub)

1. Crie um repositório no GitHub e envie esta pasta.
2. No Netlify: **Add new site → Import an existing project → GitHub** e escolha o repositório.
3. O Netlify lê o `netlify.toml` sozinho: comando `npm run build`, pasta `public`. Clique em **Deploy**.
4. O primeiro build leva alguns minutos, porque baixa os arquivos anuais de votações desde 2023.

### Atualização automática

1. No Netlify: **Site configuration → Build & deploy → Build hooks → Add build hook**. Copie a URL.
2. No GitHub: **Settings → Secrets and variables → Actions → New repository secret**, nome `NETLIFY_BUILD_HOOK`, valor = a URL.
3. O arquivo `.github/workflows/atualizar-dados.yml` dispara um novo build às 7h e às 19h (horário de Brasília). Também dá para disparar à mão na aba **Actions**.

### Publicar arrastando a pasta (sem GitHub)

Funciona, mas o Netlify não roda o build nesse modo. Gere os dados no seu computador antes (Node 18 ou mais novo):

```
npm run build
```

Depois arraste a pasta `public` para **app.netlify.com/drop**. A nuvem de palavras precisa do proxy do `netlify.toml`; neste modo ela tenta acessar a API da Câmara direto pelo navegador.

## Edição de posições pela equipe (Pauta e Proposições)

As abas **Pauta** e **Proposições** permitem marcar a posição da FPA (favorável, contrária ou indiferente) em cada proposição, o voto da FPA em cada destaque e cadastrar sessões. As alterações ficam guardadas no próprio Netlify (Netlify Blobs), valem para todos os usuários e entram no cálculo dos índices na próxima atualização.

Para liberar a edição, no Netlify vá em **Site configuration → Environment variables** e crie:

- `ADMIN_SENHA`: a senha que a equipe vai usar para editar (obrigatória).
- `BUILD_HOOK_URL`: a URL do build hook (opcional). Com ela, o botão **Recalcular índices agora** funciona.

Depois de criar as variáveis, faça um novo deploy (**Deploys → Trigger deploy**). Quem só consulta o site não precisa de senha.

### Equipe com acesso individual

1. Entre no site com o usuário `admin` e a senha `ADMIN_SENHA`.
2. Abra a aba **Equipe** (aparece só para administradores) e adicione cada pessoa: nome, usuário, senha inicial e permissão (editor ou administrador).
3. Envie à pessoa o endereço do site, o usuário e a senha. Ela entra em **Entrar para editar**.

Na mesma aba é possível gerar nova senha, bloquear ou remover alguém. As senhas ficam guardadas cifradas, e cada alteração registra o nome de quem fez.

## Redes sociais

Os perfis oficiais (Instagram, X, Facebook, YouTube) vêm dos dados abertos da Câmara e do Senado. No perfil de cada parlamentar, a equipe pode colar legendas de publicações; o sistema classifica os temas e compara com os discursos no plenário. A leitura automática de publicações do Instagram exige acesso autorizado pela Meta (por exemplo, a Meta Content Library, para instituições aprovadas) ou um fornecedor de dados contratado; quando houver esse acesso, os dados entram na mesma estrutura (tipo `post` da API `/api/posicoes`).

## Rodar no computador

```
npm run exemplo   # dados fictícios, sem internet
npm run build     # dados reais da Câmara
npm run dev       # abre em http://localhost:8080
```

## Ajustes que a equipe da FPA deve fazer

- **Núcleo da FPA:** em `config/config.json`, bloco `nucleoFPA`, ficam os nomes cujo voto majoritário define a orientação histórica da frente (hoje: Pedro Lupion, Arnaldo Jardim, Tião Medeiros, Zé Vitor, Pezenti e Evair de Melo na Câmara; Tereza Cristina e Jaime Bagattoli no Senado). A tela Metodologia mostra com quem cada nome foi associado.
- **Senadores da FPA:** a API da Câmara só lista deputados. Informe os senadores membros em `config/fpa-senadores.json` (códigos ou nomes). Enquanto a lista estiver vazia, o sistema procura a frente nas comissões do Senado e, se não achar, usa a posição da FPA na Câmara para a mesma proposição.
- **Posição oficial por votação:** em `config/posicoes-fpa.json`, informe `"id-da-votacao": "Sim"` ou `"Não"` (ou `null` para excluir). Sem isso, o sistema usa o voto da maioria dos membros da FPA, desde que pelo menos 60% deles tenham votado no mesmo sentido.
- **O que conta como votação do agro:** palavras-chave e temas em `config/config.json`.
- **Categorias temáticas (o "robô" de temas):** bloco `categorias` em `config/config.json`. Cada categoria tem os temas oficiais da Câmara que entram nela e palavras-chave para os casos sem tema oficial (como o Senado).
- **Modelo:** bloco `modelo` em `config/config.json` (força da regularização e fração das votações usada no teste retroativo).
- **Taxonomia de temas do agro:** a lista `taxonomia` em `config/config.json` alimenta os filtros, o alinhamento por tema e o simulador.
- **Comissões acompanhadas:** lista `comissoes`, com as siglas da Câmara.

Depois de alterar a configuração, faça commit: o Netlify refaz o build sozinho.

## Próximas etapas

- Notas taquigráficas das comissões da Câmara na nuvem de palavras.
- Classificação de temas com modelo de linguagem (opcional, com chave de API).
- Perfis de acesso individuais e termômetro qualitativo da equipe.

## Relatório de previsão em PDF

Na aba **Previsão**, escolha o projeto (ou clique em uma proposição na aba Proposições), ajuste as orientações e clique em **Exportar PDF**. Na janela de impressão, escolha **Salvar como PDF**. O relatório traz o projeto, um resumo, o gráfico de cadeiras, a contagem por partido e a lista de parlamentares com a chance de Sim e Não e o motivo de cada previsão.

## Senadores da FPA

A lista fica em `config/fpa-senadores.json`. Os nomes são comparados com o nome parlamentar do Senado aceitando pequenas diferenças de grafia. O log do build mostra os nomes que não encontraram senador em exercício.

## Página da proposição e acompanhamento por tema

Clique numa proposição para ver o resumo, a posição da FPA, a tramitação (lida na hora dos dados abertos da Câmara ou do Senado) e as votações nominais. No quadro **Acompanhamento**, a equipe marca um tema de interesse livre, a prioridade e uma observação. A lista de Proposições filtra por tema de interesse.

## Índice de autoridade

Nota de 0 a 100 no perfil de cada parlamentar, em quatro dimensões: avanço de propostas, força de voto e alcance, cargos e liderança, experiência. Fontes: arquivos anuais de proposições e autores e de órgãos da Câmara, serviços de processo, relatoria, mandatos, cargos e lideranças do Senado, e arquivos de resultado do TSE (eleição de 2022). Seguidores são informados pela equipe no próprio perfil. Pesos, data inicial e prazo para considerar uma matéria parada ficam em `config/config.json`, no bloco `autoridade`.

### Seguidores no Instagram pelo Apify

1. Crie uma conta em apify.com.
2. Em Settings > API & Integrations, copie o "Personal API token".
3. No Netlify, crie a variável APIFY_TOKEN com esse token e faça um novo deploy.

A mesma leitura traz as 12 publicações mais recentes de cada perfil (legenda, data, curtidas e comentários), sem custo extra; elas aparecem no quadro de redes do perfil e entram na análise de temas. Cada perfil é relido a cada 7 dias (ajuste em config/config.json, autoridade.instagram.apify). Se a leitura não terminar durante o build, os números entram na atualização seguinte. Perfis privados ou inexistentes ficam sem o dado e só são tentados de novo depois do prazo.

### Seguidores no Instagram (API oficial da Meta, opcional)

1. A conta do Instagram da FPA precisa ser profissional (Empresa ou Criador) e estar ligada a uma Página do Facebook.
2. Em developers.facebook.com, crie um app do tipo Empresa e adicione o produto "Instagram" (API com login do Facebook).
3. No Gerenciador de Negócios da Meta (Configurações do negócio), crie um Usuário do sistema administrador, dê a ele acesso ao app, à Página e à conta do Instagram, e gere um token com as permissões instagram_basic, pages_show_list, pages_read_engagement e business_management.
4. Descubra o ID da conta do Instagram da FPA (no Explorador da Graph API: /me/accounts?fields=instagram_business_account).
5. No Netlify, crie as variáveis IG_USER_ID (esse ID) e IG_TOKEN (o token) e faça um novo deploy.

Só aparecem seguidores de contas profissionais. Os perfis são lidos dos links oficiais e das correções feitas pela equipe no perfil do parlamentar.

## Leitura por IA na Indicação

O botão "Ler com IA e indicar" envia o texto do projeto e o perfil dos 40 parlamentares mais bem avaliados pelo sistema para o Claude (Anthropic), que devolve um resumo, pontos sensíveis, posição sugerida e os 5 nomes com melhor perfil, com justificativa. Só funciona para quem está logado.

Opção gratuita (recomendada): Groq.
1. Crie uma conta em console.groq.com (não pede cartão) e, em API Keys, gere uma chave (começa com gsk_).
2. No Netlify, crie a variável GROQ_API_KEY com essa chave e faça um novo deploy. Opcional: GROQ_MODEL para escolher o modelo.

Opção paga: Anthropic (Claude). Crie a chave em console.anthropic.com e cadastre como ANTHROPIC_API_KEY. Se as duas chaves existirem, o sistema usa o Groq.
