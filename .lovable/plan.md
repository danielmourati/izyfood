# Criar a filial da Pastelão Junin

## Resultado

Uma nova loja em `/pastelao-junin-filial`, com o nome "Pastelão Junin - Filial", clonada da matriz (`/pastelao-junin`) e totalmente separada dela. A matriz não é alterada em nada: as vendas, os pedidos e os atendentes dela continuam como estão.

| Item | Na matriz hoje | Na filial |
| --- | --- | --- |
| Cardápio | 27 categorias, 360 produtos, 60 sabores/adicionais/observações | Cópia completa, com preços, códigos, fotos, ordem, tamanhos e limites de sabores |
| Dados do estabelecimento | Endereço, documento, WhatsApp, Instagram, chave PIX, mensagem do cupom, Senha Mestra | Copiados iguais |
| Logo | Logo próprio | Cópia do mesmo logo, em arquivo próprio da filial |
| Mesas | 25 | 25, todas livres |
| Plano | PRO mensal até 31/12/2026 | PRO mensal até 31/12/2026 |
| Administradores | Kerllen Medeiros (kerllen@gmail.com) e Júnior (junin@gmail.com) | Os mesmos dois, com o mesmo e-mail e a mesma senha |
| Atendentes | Will e Daniel Santos | Nenhum |
| Vendas | 703 | Nenhuma |
| Pedidos | 736 (36 em aberto) | Nenhum |
| Caixas | 48 turnos | Nenhum |
| Impressoras | 2 | Nenhuma (cada loja configura as suas) |

## Como li o pedido

- "Remover todas as vendas" e "remover o login dos atendentes" valem para a filial: ela nasce sem vendas, pedidos, caixas e atendentes. Nada é apagado da matriz. Se a intenção for apagar também as vendas da matriz, me avise antes de aprovar, porque isso não tem volta.
- O estoque dos produtos é copiado com os mesmos valores da matriz.
- O acesso dos administradores é igual no início, mas independente: trocar a senha depois em uma loja não muda a outra.
- No login geral (`degust.app/login`), os dois administradores passam a ver a opção "Escolher loja", pois a mesma senha serve para as duas.

## Etapas

1. Criar a loja filial, o plano, as 25 mesas e as configurações copiadas da matriz.
2. Copiar categorias, produtos e sabores/adicionais/observações, refazendo as ligações internas (categoria de cada produto, ordem do cardápio, tamanhos de pizza, limites de sabores, produtos inativos) para que apontem só para a filial.
3. Copiar o logo para um arquivo próprio da filial.
4. Criar os acessos de Kerllen e Júnior na filial e aplicar a mesma senha que eles usam na matriz.
5. Conferir: quantidades e soma de preços iguais às da matriz, nenhuma ligação da filial com a matriz, matriz intacta, e resolução do login dos dois administradores na filial.

## Detalhes técnicos

- Loja criada por um único comando de dados idempotente, com id fixo derivado do slug (mesmo método da `pastelao-sousa-filial`); os ids de categorias, produtos e opções são remapeados, inclusive dentro de `print_settings` (`categories_order`, `products_order`, `category_pizza_configs`, `product_flavor_limits`, `inactive_product_ids`) e de `product_note_options.category_ids`.
- Não são copiados: `orders`, `sales`, `cash_registers`, `cash_movements`, `commission_records`, `consumption_vouchers`, `audit_logs`, `print_jobs`, `print_hosts`, `printer_configs`, `qz_tray_certs`, `attendant_permissions`, `payment_intents`, `customers`.
- Fotos dos produtos: primeiro verifico onde estão guardadas; se forem endereços públicos, são reaproveitados; se estiverem em pasta privada da matriz, copio para a pasta da filial.
- Administradores: contas separadas por loja (e-mail privado de login por tenant, como já é a regra do projeto), criadas pela função de usuários existente; a senha é igualada por uma migração que copia o hash da conta da matriz para a conta da filial, sem expor a senha.
- A criação das contas exige uma sessão de Super Admin na pré-visualização, como na filial anterior. Se não houver, a loja e o cardápio ficam prontos e peço para você entrar como Super Admin para concluir essa etapa.

## Fora do escopo

- Nenhuma mudança em telas ou no código do aplicativo.
- Nenhuma alteração ou exclusão de dados na matriz.
