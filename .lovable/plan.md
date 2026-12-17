# Substituir o cardápio da Pizzaria Oásis e da Churrascaria Oásis

## O que encontrei

Arquivo anexado (`cardapio_oasis_beira_rio_restaurante_2027.csv`): 304 linhas, 13 categorias, 136 itens, todos com preço.

| Categoria | Itens | Linhas |
| --- | --- | --- |
| Pizzas (5 tamanhos: B, P, M, G, GG) | 37 | 185 |
| Panquecas | 5 | 5 |
| Macarronadas | 6 | 6 |
| Carnes e Frango | 5 | 8 |
| Peixes e Mariscos | 8 | 10 |
| Porções Extras | 4 | 4 |
| Tira Gosto | 14 | 14 |
| Refrigerantes | 13 | 13 |
| Sucos Grupo 1 | 6 | 12 |
| Sucos Grupo 2 | 9 | 18 |
| Coquetéis | 9 | 9 |
| Cervejas | 9 | 9 |
| Doses | 11 | 11 |

Situação atual das lojas:

- Pizzaria Oásis: 16 categorias, 175 produtos, 3 observações de pizza ("Sem cebola", "Sem milho e ervilha", "Sem tomate"), 3 mesas abertas (1, 3 e 15).
- Churrascaria Oásis: 13 categorias, 169 produtos (Carnes, Sandubas, Pastéis, Caldos etc.), nenhuma observação, 3 mesas abertas (40, 49 e 50).
- Nenhuma das duas tem vendas, entradas de estoque ou fichas emitidas.

## O que será feito

1. Apagar, nas duas lojas, todos os produtos e todas as categorias atuais, junto com as configurações que dependem deles (tamanhos e limites de sabores das pizzas, ordem das categorias e dos produtos).
2. Gravar o cardápio do anexo, idêntico nas duas lojas:
   - 13 categorias na ordem do arquivo.
   - Pizzas: 37 sabores, cada um com os 5 tamanhos e preços do arquivo; limites de sabores iguais aos que a Pizzaria já usa (B 1, P 1, M 2, G 3, GG 4).
   - Demais itens: um produto por variação, com a variação no nome quando o item tem mais de uma (ex.: "SUCO DE ACEROLA - 300ml" e "SUCO DE ACEROLA - Jarra 1L", "TORTA DE CAMARÃO - 1/2 Porção (200g)" e "- Inteira (400g)"), como no cardápio anterior.
   - Descrições e códigos de busca conforme o arquivo; estoque zerado e sem controle de estoque; sem imagens.
3. Conferir depois da gravação: quantidades por categoria e soma dos preços, comparadas com o arquivo, em cada loja.
4. Atualizar a anotação de referência do cardápio Oásis com os novos preços.

## O que não será alterado

- Mesas e pedidos abertos das duas lojas: os itens já lançados continuam nas mesas com nome e preço de quando foram lançados.
- As 3 observações de pizza da Pizzaria ("Sem cebola" etc.): ficam mantidas e continuam ligadas à categoria Pizzas, pois não constam no anexo e foram cadastradas pela loja. Se preferir removê-las, diga ao rejeitar o plano.
- Endereço, CNPJ, WhatsApp, logo, usuários, plano, impressoras, mesas, taxa de serviço e clientes.
- Nenhuma tela ou regra do sistema muda.

## Pontos de atenção

- A Churrascaria perde o cardápio atual inteiro (169 produtos de churrascaria) e passa a ter o mesmo cardápio da Pizzaria. A exclusão não pode ser desfeita.
- No arquivo, o código 44 aparece em dois itens diferentes (ESPAGUETE À MODA DA CASA e ESPAGUETE AMATRICIANO). Será gravado como está; a busca por 44 mostrará os dois até um deles ser corrigido.
- Variações do mesmo item compartilham o mesmo código (ex.: código 53 nas duas porções de FILÉ NA CHAPA COM LEGUMES), como no arquivo.
- Pizzas, Cervejas, Doses e 5 coquetéis não têm código no arquivo e ficam sem código.

## Detalhes técnicos

- Uma única operação de dados por loja, em transação: `DELETE` de `products` e `categories` por `tenant_id`, seguido dos `INSERT`; `product_note_options` não é apagada.
- IDs determinísticos (loja + categoria + item + variação), mantendo o mesmo ID da categoria Pizzas na Pizzaria para que as observações existentes continuem válidas.
- `store_settings.print_settings`: recriar `category_pizza_configs`, `product_flavor_limits`, `categories_order` e `products_order`; demais chaves preservadas (na Churrascaria as quatro chaves passam a existir).
- `orders`, `sales`, `store_tables`, `stock_entries` e `consumption_vouchers` não são tocadas (os itens dos pedidos são cópias em JSON, sem vínculo obrigatório com `products`).
- Sem migração de esquema e sem alteração de código.
