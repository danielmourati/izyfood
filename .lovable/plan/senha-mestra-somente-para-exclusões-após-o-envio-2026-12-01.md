# Senha Mestra somente para exclusões após o envio

## Regra combinada
- **Item novo, ainda não enviado:** excluir sem solicitar Senha Mestra, mesmo que ela esteja configurada.
- **Item já enviado:** exigir a Senha Mestra quando ela estiver configurada na loja.
- **Excluir ou cancelar o pedido inteiro:** exigir a Senha Mestra se houver ao menos um item já enviado; se todos os itens forem novos, não pedir senha.
- **Senha Mestra não configurada:** manter a exclusão sem senha, conforme sua confirmação.
- Em pedidos mistos, um item novo pode ser excluído livremente; os itens enviados continuam protegidos. A regra vale para Mesas e Balcão, no computador e no celular.

## Alterações previstas
1. Ajustar a exclusão individual para abrir a janela de autorização apenas para itens enviados.
2. Aplicar o mesmo critério à exclusão total em Mais Opções e ao cancelamento na tela Pedidos, mantendo as confirmações comuns que forem necessárias, sem campo de senha para pedidos não enviados.
3. Preservar a validação da Senha Mestra e a exceção de senha não configurada. Senha incorreta não autoriza a exclusão de itens enviados quando a senha estiver configurada.
4. Corrigir os registros de auditoria para distinguir exclusão de item novo, exclusão sem senha configurada e exclusão efetivamente autorizada por senha — sem registrar autorização onde ela não ocorreu.

## Detalhes técnicos
- O fluxo de envio consultado usa `printed` para marcar itens que foram impressos ou aceitos na fila do Caixa. Reutilizar esse indicador, sem criar uma segunda definição de envio.
- Não considerar o simples clique em Enviar como envio concluído: uma tentativa que falhou antes de ser aceita não transforma um item novo em enviado.
- Centralizar o critério de autorização e aplicá-lo aos caminhos de exclusão equivalentes; preservar as proteções existentes de salvamento, sincronização e liberação de mesas.
- Não alterar estornos de pagamentos, regras de impressão, permissões gerais ou estrutura do banco nesta mudança.

## Validação
- Testar item novo sem senha, item enviado com senha configurada, senha incorreta e senha correta.
- Testar exclusão total de pedido só com itens novos e de pedido misto.
- Testar que senha não configurada continua permitindo a exclusão, inclusive após envio.
- Testar os registros de autorização na auditoria.
- Conferir o fluxo em sessão autenticada, usando um pedido de teste e sem imprimir nem excluir pedidos reais da loja.
