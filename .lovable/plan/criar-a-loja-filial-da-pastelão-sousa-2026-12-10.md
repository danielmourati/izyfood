# Criar a loja filial da Pastelão Sousa

## Resultado

Uma nova loja em `/pastelao-sousa-filial`, totalmente separada da matriz (`/pastelao-sousa`): cardápio, pedidos, caixa, clientes, impressoras e usuários próprios. Nada na matriz é alterado.

| Item | Na filial |
| --- | --- |
| Nome | Pastelão Sousa - Filial |
| Endereço da loja | `/pastelao-sousa-filial` |
| Administradora | Ana Kelly, com o mesmo e-mail (araujioana@gmail.com) e uma senha provisória |
| Plano | PRO mensal, ativo por 30 dias a partir da criação, sem histórico de pagamentos |
| Cardápio | Cópia completa do atual da matriz |
| Dados do estabelecimento | Em branco, para a administradora preencher |

## O que é copiado da matriz

- 13 categorias, com o setor de impressão e as regras de mínimo/máximo de sabores.
- 178 produtos, com preço, descrição, código de busca, unidade, custo e setor de impressão.
- 29 sabores, adicionais e observações, já ligados às categorias da filial.
- Configurações do cardápio: ordem das categorias e dos produtos, tamanhos de pizza (P, M, G, GG) e tipo de negócio (Pastelaria).
- Logo da marca, salvo como um arquivo próprio da filial, para que trocar um não afete o outro.

## O que NÃO é copiado

- Os 4 atendentes (Evandro, Rafaela, Maria Eduarda e Gustavo) e suas permissões.
- Pedidos, vendas, caixas, movimentações, comissões e auditoria.
- Clientes, fornecedores e entradas de estoque; o estoque dos produtos começa zerado.
- Impressoras, certificado de impressão e fila de cupons (a filial configura as suas).
- Endereço, documento, WhatsApp, Instagram, chave PIX e Senha Mestra.
- Histórico de pagamentos do plano.

## Padrões da filial

- 80 mesas livres, como na matriz, e taxa de serviço 0%.
- Mensagem do cupom "Obrigado pela preferência!" desativada, como na matriz.

## Acesso da administradora

- Na filial: entra por `/pastelao-sousa-filial/login` com o e-mail dela e a senha provisória, que informo ao final. Ela troca a senha em Meu Perfil.
- Na matriz: continua entrando normalmente por `/pastelao-sousa/login`, com a senha atual.
- Como o e-mail passa a existir em duas lojas, a tela de login geral (sem o nome da loja no endereço) leva sempre à matriz. Para a filial, ela deve usar o endereço da filial.

## Passos

1. Confirmar que `/pastelao-sousa-filial` ainda não existe (verificado agora: não existe).
2. Criar a loja e a administradora pelo mesmo caminho usado no Super Admin, que já cria mesas, configurações iniciais e o vínculo de admin.
3. Ajustar o plano para PRO mensal ativo, com vencimento em 30 dias.
4. Copiar categorias, produtos e sabores/adicionais com novos identificadores e religar tudo às categorias da filial.
5. Copiar as configurações do cardápio trocando os identificadores antigos pelos novos, deixar os dados do estabelecimento em branco, ajustar para 80 mesas e remover impressoras padrão criadas no passo 2.
6. Copiar o logo para um arquivo próprio da filial.
7. Conferir: contagens iguais às da matriz (13 / 178 / 29), nenhum registro da filial apontando para a matriz, apenas 1 usuário (admin), plano PRO ativo, e login da administradora funcionando na filial e na matriz.

## Detalhes técnicos

- Criação via Edge Function `create-tenant` (service role), com `contact_email = araujioana@gmail.com`; o login interno é gerado por `makeTenantLoginEmail(slug)`, então a conta de autenticação da filial é distinta da conta da matriz (cuja `login_email` é o próprio e-mail). `resolve_tenant_login` resolve por slug; `resolve_login_any` passa a ver 2 logins e devolve o e-mail cru, que é a conta da matriz.
- `tenant_plans`: `plan='pro_monthly'`, `status='active'`, `current_period_end = now() + 30 dias`, `trial_ends_at` nulo, `mp_customer_id` sem `manual_payments`.
- Cópia por SQL de dados (sem mudança de esquema), com tabela temporária de mapeamento `id antigo -> id novo` para categorias e produtos:
  - `products.category_id` remapeado; `stock = 0`.
  - `product_note_options.category_ids` (jsonb) remapeado.
  - `store_settings.print_settings`: remapear `categories_order`, `products_order`, `inactive_product_ids`, chaves de `category_pizza_configs` e `product_flavor_limits`; manter `business_types`, `hiddenSectors`, `sectorNames`; zerar `address`, `document`, `whatsapp`, `instagram`, `pixKey`; `storeName` = nome da filial.
- `store_tables`: completar até 80 (o gatilho cria 5).
- `printer_configs` criadas pelo `create-tenant` a partir do modelo são removidas.
- Logo: copiar `product-images/tenant-logos/pastelao-sousa.webp` para `tenant-logos/pastelao-sousa-filial.webp` e gravar a nova URL em `tenants.logo`.
- Nenhum arquivo de código do app é alterado.
