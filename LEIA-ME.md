# Controle de Concretagem: como publicar no Netlify

App para preencher a ficha de Controle de Concretagem pelo celular e pelo computador.
As fichas ficam guardadas no próprio Netlify (Netlify Blobs) e todo mundo da equipe vê as mesmas fichas.
O acesso é protegido por um **código de acesso** que você escolhe.

## O que tem nesta pasta

| Arquivo / pasta | Para que serve |
|---|---|
| `public/` | O app (página, ícones, arquivos para instalar no celular) |
| `netlify/functions/api.mjs` | O "servidor" que salva e lê as fichas |
| `netlify.toml` | Configuração do Netlify (já pronta) |
| `package.json` | Lista o pacote que o servidor usa (`@netlify/blobs`) |
| `ficha-01-one-residence.json` | A ficha 01 (One Residence, 03/12/2026) para importar no app |

> **Importante:** o "arrastar e soltar" do Netlify (Netlify Drop) publica só a página.
> A parte que salva as fichas (a pasta `netlify/functions`) precisa ser publicada pelo
> **GitHub** (opção A) ou pelo **Netlify CLI** (opção B).

---

## Opção A: GitHub + Netlify (recomendada, sem instalar nada)

### 1. Coloque os arquivos no GitHub
1. Crie uma conta grátis em <https://github.com> (se ainda não tiver).
2. Clique em **New repository**. Nome: `controle-concretagem`. Marque **Private**. Clique em **Create repository**.
3. Na página do repositório, clique em **uploading an existing file**.
4. Abra a pasta descompactada `controle-concretagem` no seu computador, selecione **tudo o que está dentro dela**
   (`public`, `netlify`, `netlify.toml`, `package.json`...) e arraste para a página do GitHub.
   Confira se as pastas `public` e `netlify` aparecem na lista.
5. Clique em **Commit changes**.

### 2. Publique no Netlify
1. Entre em <https://app.netlify.com> (dá para entrar com a conta do GitHub).
2. **Add new project → Import an existing project → GitHub**. Autorize e escolha `controle-concretagem`.
3. Não precisa mudar nada na tela de configuração (o `netlify.toml` já resolve). Clique em **Deploy**.

### 3. Crie o código de acesso
1. No projeto do Netlify: **Project configuration** (em contas mais antigas aparece *Site configuration*) **→ Environment variables → Add a variable**.
2. Key: `APP_KEY`  ·  Value: o código da equipe (ex.: uma frase que só vocês saibam).
3. Salve e depois vá em **Deploys → Trigger deploy → Deploy project** para o código passar a valer.

### 4. Use
1. Abra o endereço do site (algo como `https://controle-concretagem.netlify.app`).
   Para trocar o nome do endereço: **Project configuration → Change project name**.
2. Digite o código de acesso (só na primeira vez em cada aparelho).
3. Para trazer a ficha 01: **Configurações → Importar backup →** escolha `ficha-01-one-residence.json`.

Para atualizar o app no futuro, é só trocar os arquivos no GitHub: o Netlify publica sozinho.

---

## Opção B: Netlify CLI (para quem tem Node.js instalado)

Dentro da pasta `controle-concretagem`:

```bash
npm install
npx netlify-cli login
npx netlify-cli init            # cria o projeto no Netlify
npx netlify-cli env:set APP_KEY "seu-codigo-aqui"
npx netlify-cli deploy --prod
```

---

## Instalar no celular (fica como um aplicativo)

- **Android (Chrome):** abra o site → menu ⋮ → **Instalar app** (ou **Adicionar à tela inicial**).
- **iPhone (Safari):** abra o site → botão Compartilhar → **Adicionar à Tela de Início**.

O app abre mesmo sem sinal na obra. O que for preenchido fica guardado no aparelho e é enviado
sozinho quando a internet voltar (o indicador no topo mostra "Sem internet · salvo no aparelho").

## Dia a dia

- **Tudo em MAIÚSCULAS:** o que for digitado é gravado em letra maiúscula (menos e-mail e código de acesso), para manter as fichas padronizadas.

- **Abas Fichas, Obras e Clientes** (no topo). Cadastre o cliente, depois a obra ligada a ele
  (dá para criar o cliente na hora, dentro do cadastro da obra).
- **Na ficha**, escolha a obra em **Obra cadastrada**: cliente, local, central e o responsável na obra
  com telefone são preenchidos sozinhos. Os campos continuam editáveis só naquela ficha.
- Nos cartões de obra: **+ Ficha** já abre uma ficha preenchida; **Ver fichas** mostra só as fichas daquela obra.

- **Responsável:** cada ficha tem os botões Giovani / André / Renan. Para mudar a lista: **Configurações**.
- **PDF da ficha:** no computador baixa o PDF; no celular abre o menu de compartilhar (WhatsApp, e-mail, salvar em Arquivos).
- **Enviar no WhatsApp:** manda um resumo em texto da ficha.
- **Duplicar para nova ficha:** cria a próxima ficha da mesma obra com obra e dosagem já preenchidas.
- **Relatórios:** filtre as fichas por funcionário, período (data da concretagem ou de cadastro), obra e cliente.
  Mostra os totais por funcionário, quando cada ficha foi cadastrada e alterada (e por quem) e o **Histórico** de cada uma.
  Dali dá para baixar a **planilha em Excel** e um **ZIP com os PDFs** das fichas filtradas.
- **Assinaturas:** no termo de responsabilidade há uma assinatura para quem autorizou o item 5.6.2, outra para o item 5.7.2,
  e no fim da ficha a assinatura final do responsável. Assina-se com o dedo; sai no PDF com nome, data e hora. É uma assinatura eletrônica simples (não é certificado digital).
- **Lixeira:** ficha excluída vai para a lixeira (em Relatórios → "Mostrar a lixeira") e pode ser restaurada.
- **Quem usa este aparelho:** em Configurações, escolha o nome; as alterações ficam registradas no histórico com ele.
- **Backup:** em **Configurações → Baixar backup** você baixa todas as fichas num arquivo. Vale fazer de vez em quando.
- Se duas pessoas alterarem a mesma ficha ao mesmo tempo (por exemplo, uma delas sem internet),
  nada se perde: a alteração de quem ficou sem internet vira uma ficha "(cópia)" para conferir.

## Atualizar o app (quando receber arquivos novos)

1. No GitHub, abra o repositório e clique em **Add file → Upload files**.
2. Arraste as pastas **public** e **netlify** (e o LEIA-ME.md) da pasta nova descompactada.
   Os arquivos com o mesmo nome são substituídos.
3. Clique em **Commit changes**. O Netlify publica sozinho em cerca de 1 minuto.

## Trocar o código de acesso

Mude o valor de `APP_KEY` no Netlify e faça um novo deploy. Na próxima vez que abrirem o app,
todos terão que digitar o código novo.
