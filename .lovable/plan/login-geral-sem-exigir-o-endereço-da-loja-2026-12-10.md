# Login geral sem exigir o endereço da loja

## Diagnóstico confirmado

O e-mail informado na imagem, `oliveira@gmail.com`, está vinculado a duas lojas ativas: Pizzaria Oasis e Churrascaria Oasis, com contas independentes.

A consulta realizada confirmou que `resolve_login_any` devolve o e-mail de contato em vez de um endereço de autenticação quando existem vários vínculos. O login geral usa esse resultado para autenticar, portanto não identifica qual das duas contas deve receber a senha. O login com endereço de loja usa `resolve_tenant_login` e resolve a conta específica.

Isso explica a falha de identificação; não confirma que a senha da imagem esteja incorreta. Nenhuma senha real foi testada nesta investigação.

## Comportamento aprovado

Em `https://degust.app/login`:

1. O usuário informa apenas e-mail e senha.
2. Se as credenciais autorizarem uma única loja, entra diretamente nela.
3. Se a mesma senha autorizar mais de uma loja, aparece uma escolha entre essas lojas.
4. Se nenhuma conta aceitar a senha, permanece a mensagem genérica de credenciais incorretas.
5. Cada loja conserva sua própria conta, senha, permissões e dados. Não unificar cadastros nem copiar senhas.

## Implementação em ordem

1. Criar uma função de login na Lovable Cloud que encontre internamente as contas candidatas pelo e-mail e valide a senha de cada conta com o serviço de autenticação. Não entregar a lista de contas ao navegador antes dessa validação.
2. Retornar a sessão somente quando houver um único acesso válido. Quando houver vários, retornar apenas a identificação mínima das lojas cujas credenciais foram validadas, sem iniciar uma sessão arbitrária no navegador.
3. Ao escolher uma loja, validar novamente as credenciais e o vínculo com a loja selecionada antes de entregar a sessão. Não confiar na escolha enviada pelo navegador como autorização.
4. Atualizar o login geral para tratar os três resultados: entrada direta, escolha de loja ou credenciais inválidas. Manter a senha apenas temporariamente em memória durante esse fluxo e limpar ao concluir, cancelar ou alterar as credenciais.
5. Preservar o acesso de Super Admin, as contas legadas e os logins por `/:slug/login`. Após autenticar, aguardar os dados da conta correspondente antes de encaminhar para a loja.
6. Acrescentar testes e verificar o fluxo no computador e no celular, incluindo o endereço publicado após disponibilizar a correção.

## Segurança e limites

- A função é pública por ser um ponto de entrada de login, mas a senha validada pelo serviço de autenticação é obrigatória para qualquer resposta com acessos autorizados ou sessão.
- Não listar lojas por e-mail antes da validação da senha, não retornar endereços internos de autenticação e não registrar senhas ou tokens nos logs.
- Descartar/revogar as sessões temporárias usadas para conferir candidatos; manter apenas a sessão finalmente escolhida.
- Distinguir falhas de serviço e indisponibilidade de senha incorreta. Uma validação incompleta não deve provocar escolha automática de uma loja.
- Revalidar a disponibilidade da loja selecionada; lojas inativas não podem receber acesso.
- Não modificar senhas, usuários, permissões, isolamento entre lojas ou configurações globais de autenticação.

## Detalhes técnicos

- Pontos envolvidos: `src/contexts/AuthContext.tsx`, `src/pages/Login.tsx` e uma nova função em `supabase/functions/`.
- A resolução de candidatos ocorre apenas na função, usando leitura administrativa de `tenant_members` e `tenants`; a validação de senha usa a autenticação padrão, nunca comparação manual de hashes.
- Manter `resolve_tenant_login` para o caminho com slug. O login geral deixa de depender de `resolve_login_any` para resolver casos com vários vínculos.
- Não são necessárias novas tabelas nem mudanças no modelo de contas. Utilizar os perfis e papéis existentes.
- Adotar limites de duração e concorrência para a conferência dos candidatos, respeitando os limites do serviço de autenticação; não criar tentativas repetitivas automáticas.

## Validação

- E-mail com uma loja: entrada direta.
- E-mail com várias lojas e senha válida em apenas uma: entrada na conta correta.
- E-mail e senha válidos em várias lojas: escolha apenas entre acessos autorizados.
- Escolha adulterada ou loja não autorizada: acesso recusado.
- Senha incorreta ou e-mail inexistente: nenhuma sessão nem lista de lojas.
- Loja inativa: não autorizar acesso.
- Super Admin e login específico por loja: comportamento preservado.
- Falha ou demora do serviço: erro apropriado, sem encaminhamento para loja arbitrária.

Não usar a senha visível na imagem para testes nem alterar credenciais reais. A conferência final com as contas Oasis depende do proprietário inserir a senha diretamente na tela.
