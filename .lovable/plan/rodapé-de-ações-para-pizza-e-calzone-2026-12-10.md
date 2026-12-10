# Rodapé de ações para pizza e calzone

## O que encontrei

- No celular, ao lançar um produto comum (ex.: Crepe de Camarão) aparece o rodapé verde com **+1**, **-1**, lixeira e o botão de observações/adicionais. Esse rodapé só é ativado no lançamento direto de produtos comuns; ao concluir uma pizza ou calzone ele nunca é ativado, então o atendente não tem como ajustar o item logo após lançar.
- Os botões do rodapé localizam o item pelo produto do cardápio. Para pizza isso não serve: a pizza montada (tamanho + sabores) é um item próprio, e o **+1** hoje reabriria a montagem em vez de somar uma unidade.
- Ao reabrir uma pizza já lançada para editar, a janela usa o preço do produto do cardápio, e não o preço do tamanho escolhido, o que pode alterar o valor do item ao salvar.
- Na Pizzaria Oasis não há nenhuma observação ou adicional cadastrado (consulta feita agora: zero registros). Por isso a janela da pizza mostra apenas os sabores e o campo "Digite aqui outras observações…". As listas de "tirar/incluir" aparecem automaticamente quando houver opções cadastradas para a categoria Pizzas.

## O que será feito

1. **Mostrar o rodapé verde após lançar pizza/calzone** (nos dois caminhos: sabor único e vários sabores), com o nome montado (ex.: "Pizza M (2 Sabores)"), o preço e a quantidade do item recém-lançado.
2. **Botões do rodapé agindo sobre o item lançado**, não sobre o produto do cardápio:
   - **+1**: soma uma unidade da mesma pizza (mesmo tamanho, sabores e observações).
   - **-1**: diminui uma unidade; na última, remove o item.
   - **Lixeira**: remove somente esse item ainda não enviado.
   - **Observações/adicionais**: abre a janela do item com os sabores já escolhidos, o campo de observações e as listas de observações, bordas e adicionais da categoria.
   - **VOLTAR** e **REVISAR** continuam como hoje.
3. **Editar pizza sem alterar o preço**: ao reabrir a pizza (pelo rodapé ou pela revisão), manter o preço do tamanho escolhido e os limites de sabores do item, recalculando apenas os adicionais.
4. Produtos comuns continuam exatamente como estão.

## O que não muda

- Montagem em duas etapas (configuração → sabores), limites de sabores e preço pelo maior valor.
- Regra de Senha Mestra: itens já enviados continuam exigindo autorização; o rodapé só atua em itens novos.
- Cardápio, pedidos existentes, impressão e pagamentos.

## Detalhes técnicos

- `ConsumerOrderModal.tsx`: novo estado com o id do item selecionado no rodapé (além de `selectedMobileProduct`); `handlePizzaStepComplete` (modo direto) e `handleConfirmCustomization` (quando vier da montagem de pizza) passam a selecionar o item criado. Rodapé lê nome/preço/quantidade do item; +1/-1/lixeira/personalizar operam por `item.id` quando o item é montado.
- `handleEditItemCustomization` / `handleCustomizeSelectedMobileProduct`: para itens de categoria pizza/calzone, montar o produto de edição a partir do item (nome, preço base, `flavorRequired`/`flavorMin`/`flavorMax` derivados dos sabores salvos) em vez do produto do catálogo.
- Subtotal no +1/-1 de item montado: (preço base + adicionais) × quantidade.
- Testes: lançar pizza mostra o rodapé; +1/-1/lixeira afetam só aquele item; editar preserva preço do tamanho e sabores. Conferência no celular (393×610) na Pizzaria Oasis.

## Ideia opcional

- Cadastrar para a categoria Pizzas da Oasis as observações (ex.: "Sem cebola") e adicionais/bordas com preço, para o atendente marcar em vez de digitar. Preciso da lista e dos valores.
