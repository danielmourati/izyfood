# Separar a escolha de sabores da configuração da pizza

## Objetivo
Dar à lista de sabores uma etapa própria, com espaço para visualização e rolagem, sem exibir os sabores abaixo de “quantos sabores?” na mesma tela.

## Situação conferida
O fluxo atual em `PizzaOrderStep` reúne tamanho, quantidade de sabores e lista na mesma tela. O bloco de configuração não encolhe, enquanto a lista ocupa o espaço restante. Na imagem enviada, esse espaço fica reduzido a praticamente um sabor.

## Fluxo proposto
1. **Configurar pizza:** mostrar o produto, os tamanhos e “quantos sabores?”, sem a lista abaixo. Um botão **PRÓXIMO: SABORES** abre a etapa seguinte, inclusive quando a escolha for um sabor.
2. **Escolher sabores:** substituir a configuração extensa por um resumo compacto do tamanho e da quantidade escolhidos. A lista ocupa o espaço disponível e tem rolagem própria; os botões permanecem acessíveis no rodapé.
3. **Voltar:** nesta segunda etapa, **VOLTAR** retorna à configuração sem perder escolhas. Na primeira etapa, mantém o retorno atual à lista de produtos.
4. **Concluir:** preservar o comportamento atual de seleção, personalização e revisão do pedido. Avançar de etapa não adiciona nem salva um item por si só.

## Escopo e regras preservadas
- Aplicar a separação no fluxo compartilhado de montagem da pizza, no celular e no computador.
- Manter tamanhos disponíveis, limites de sabores, preços e cálculo pelo maior valor.
- Preservar as seleções ao voltar e avançar; se o tamanho ou a quantidade mudar, respeitar as regras atuais de compatibilidade.
- Não alterar o fluxo específico de produtos que permitem exclusivamente um sabor e já mostram personalização no lugar da lista.
- Manter o modal Localizar Produto aberto quando a personalização estiver sobre ele e preservar o fechamento hierárquico por ESC.
- Não modificar cardápio, pedidos existentes, impressão ou pagamentos.

## Detalhes técnicos
- Adicionar estado local de etapa em `src/components/consumer/PizzaOrderStep.tsx`, reiniciado quando mudar o produto inicial.
- Renderizar configuração e lista em etapas mutuamente exclusivas, mantendo os manipuladores atuais de seleção e conclusão.
- Garantir `min-height: 0` nos contêineres flexíveis necessários e rolagem interna para configuração e lista, sem deslocar o rodapé para fora da tela.
- Conferir os contêineres de `ConsumerOrderModal` que alojam o fluxo no celular e no computador; ajustar somente as restrições de altura necessárias.

## Validação
- Acrescentar testes para avanço com um e vários sabores, retorno preservando escolhas e ausência de conclusão automática ao avançar.
- Testar que a quantidade exigida continua bloqueando a conclusão incompleta e que o preço não muda pela troca de etapa.
- Conferir na Pizzaria Oasis o tamanho M e as opções de um e dois sabores, incluindo rolagem até o último sabor e retorno à configuração.
- Verificar celular de pouca altura e computador, mantendo resumo e ações visíveis.
- Confirmar compilação e testes antes de concluir.
