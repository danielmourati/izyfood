# PIX com entrada de valor e atalhos

## Alterações
- Retirar da janela de pagamento PIX a geração e exibição do QR Code, o código Copia e Cola e o aviso para cadastrar chave PIX. Não alterar a chave salva nas configurações nem outros usos dela.
- Usar o pagamento em dinheiro como referência: campo de valor em destaque, botão para preencher o saldo restante e atalhos de R$ 2,00, R$ 5,00, R$ 10,00, R$ 20,00, R$ 50,00 e R$ 100,00.
- Permitir clicar para substituir o valor e Shift + clique para somar, como no dinheiro, além de limpar o campo.
- Ao abrir PIX, manter o saldo restante preenchido e colocar o foco no campo de valor, selecionando o conteúdo para facilitar a edição. Usar fonte maior, contraste e borda de destaque.
- Aplicar a experiência no desktop e no mobile, mantendo os controles acessíveis e sem cortar o conteúdo.
- Preservar os botões Voltar e Confirmar Pagamento PIX, o registro como PIX e os pagamentos parciais e combinados. Não alterar regras de pagamento, troco ou finalização.

## Detalhes técnicos
- Ajustar as duas apresentações de PIX em `CheckoutModal.tsx`, reutilizando `CurrencyInput`, os formatadores BRL e a lógica existente dos atalhos de dinheiro.
- Remover desse checkout o cálculo de `pixPayload` e a chamada ao serviço externo de QR Code, sem modificar o gerador compartilhado usado em outros locais.
- Manter as validações existentes de valor positivo e limite do saldo restante, bem como a hierarquia de fechamento por ESC.

## Validação
- Conferir na tela, com sessão autenticada, a abertura do PIX, foco inicial, digitação, preenchimento do saldo, atalhos, soma com Shift e limpeza, em desktop e mobile.
- Verificar que abrir PIX não gera QR Code nem faz requisição ao serviço de QR Code.
- Registrar um pagamento parcial PIX e conferir sua leitura na lista de pagamentos e o saldo restante; verificar também o retorno por Voltar e ESC.
- Executar os testes pertinentes e conferir os erros de compilação antes de concluir.