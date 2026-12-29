# Roadmap

- [x] Logo: compressão automática proporcional e transparente (até 1024 px/512 KB; origem até 20 MB), confirmação do salvamento e feedback junto ao campo sem toast. 7 testes aprovados; anexo enviado e lido comprimido (~48 KB), imagem >5 MB reduzida (~406 KB), falha simulada permite tentar novamente. Atualização do logo simulada na tela para preservar a identidade atual; arquivos temporários removidos. Falha original não reproduzida no armazenamento real; políticas mantidas.

- [x] Separar configuração e lista de sabores da pizza no fluxo compartilhado de Mesas/Balcão e Localizar Produto; retorno preserva escolhas, lista com rolagem e rodapé acessível. 30 testes aprovados; celular de 390×600 e computador conferidos na Pizzaria Oasis sem concluir pedidos; compilação sem erros.

- [x] Corrigir colisão de canais ao reconectar Produtos; nomes únicos por assinatura também no diagnóstico e no servidor de impressão, mantendo os tópicos compartilhados. 17 testes aprovados e compilação sem erros; reconexão real, navegação e recarga conferidas com sessão da Pizzaria Oasis, sem alterar dados.

- [x] Corrigir login geral com identificação pela senha e escolha apenas entre lojas autorizadas; função general-login implantada, contas e senhas preservadas, login específico mantido.
- [x] Validar 19 testes das regras de acesso e escolha, função com Deno check, rejeição real de credenciais inexistentes e campos inválidos; escolha e cancelamento desktop/mobile conferidos com respostas simuladas, sem criar contas ou alterar senhas.
- [ ] Conferir entrada real das contas Oasis e Super Admin no endereço publicado — depende da publicação da tela e do proprietário informar a senha diretamente no sistema; nenhuma senha da imagem foi usada.

- [x] Substituir QR Code do checkout PIX por campo focado e destacado e atalhos de valores no desktop/mobile; 10 testes aprovados, conferência autenticada de foco e soma, PIX parcial salvo e relido ao reabrir, nenhuma requisição de QR Code. Dois pedidos de teste excluídos sem impressão ou venda.

- [x] Aplicar Senha Mestra somente à exclusão de itens enviados ou pedidos com itens enviados; preservar exceção de senha não configurada e registrar autorização real na auditoria.
- [x] Validar 255 testes; conferir na sessão atual remoção de item novo persistida, reabertura e proteção do item enviado. Pedido de teste limpo sem impressão; auditoria confirmou ausência de autorização por senha na exclusão do item novo.

- [x] Corrigir erro React ao abrir histórico de cobranças com forma de pagamento estruturada pelo Mercado Pago; erro reproduzido e 6 testes aprovados, sem alterar pagamentos. Conferência autenticada indisponível: não há conta correspondente ao solicitante.

- [x] Investigar itens impressos ausentes no Zezinho; proteger lançamentos com pendências duráveis por loja, confirmação por revisão, atualização sem sobrescrever itens locais e salvamento antes da impressão. Comparação das comandas disponíveis com mesas abertas não encontrou itens ausentes.
- [x] Testar persistência, reabertura, remoções explícitas, isolamento por loja e confirmação de versões; página da loja abriu sem erros.
- [ ] Conferir lançamento, reconexão e impressão pela tela real do Zezinho — requer sessão autenticada na prévia e impressora da loja; a conta do solicitante não pôde ser encontrada automaticamente.

- [x] Corrigir repetição de cupons recuperados automaticamente: contas retornam o canal real; envio persistido bloqueia novas tentativas entre aparelhos; Bluetooth não reinicia o cupom; recuperação usa uma via; confirmação pendente é persistida. 33 testes aprovados.
- [ ] Conferir recuperação com servidor real e papel — requer sessão na prévia e impressora física; a sessão automática não encontrou conta do solicitante.

- [x] Importar e adaptar o cardápio público Menuzin de pastelaojunin: 27 categorias, 351 produtos/tamanhos, zero duplicações; 335 IDs preservados, 16 produtos acrescentados, fotos e descrições atualizadas, sabores pagos incluídos e catálogo autenticado conferido. Limites obrigatórios de seleção do Menuzin não reproduzidos; foto da Fanta Uva Lata bloqueada na origem.

- [x] Remover Cupons e Auditoria das configurações e a recuperação de senha da tela de entrada; manter dados e registros internos.

- [x] Garantir um único servidor de impressão por tenant e bloquear ativação nos demais aparelhos; trava atômica e validação do dono aplicadas no banco.
- [x] Incluir cupons falhos nas tentativas automáticas; 21 testes aprovados, incluindo bloqueio por aparelho e recuperação da fila.
- [ ] Conferir bloqueio com duas sessões reais e saída física de cupom falho — depende de login na prévia e impressora física disponível.

- [x] Classificar sabores no cadastro e separar Sabores/Adicionais nas telas e cupons; testes de quantidades e reabertura aprovados.
- [ ] Conferir cadastro e pedido com login real e impressão física — sessão automática indisponível; depende de login na prévia e teste no papel.

- [x] Corrigir formato QZ 2.x para command/hex, ampliar calibração com amostras isoladas, permitir índice validado por impressora e amostra da configuração salva; 79 testes aprovados.
- [ ] Confirmar acentos na impressora física e escolher calibração definitiva — aguarda foto do novo teste e marca/modelo real; tela autenticada não verificada por ausência de sessão disponível.

- [x] Destacar o tipo e o número do pedido na comanda.
- [x] Adicionar fonte dupla por impressora.
- [x] Adicionar duas vias somente para pedidos novos.
- [x] Preservar a intenção pela fila do Caixa e separar reimpressões.
- [x] Validar tipagem, testes da cozinha e compilação.
- [x] Mover fila e conexão Bluetooth para depois de Onde imprimir.
- [x] Aplicar UTF-8 compatível com o perfil Bematech e largura compartilhada de 27/40 colunas.
- [x] Validar cupons, prévia e compilação final.
- [x] Acentuação por impressora (CP850 padrão) com folha de teste de calibração.
- [x] Teste de acentuação na Bematech: linhas 1, 2 e 3 corretas; mantida a opção 1 (CP850).
- [x] Substituir o ID pela mesa e fixar fonte dupla no cabeçalho, produtos e adicionais das comandas da cozinha.
- [x] Balcão no fluxo das Mesas; PDV removido
- [x] Fixar o atendente que abriu o pedido e exibi-lo nas comandas e contas.
- [x] Listar administradores e atendentes cadastrados e permitir troca do responsável somente por admin.
- [x] Adequar comandas compactas às colunas ativas, fonte configurada e separadores entre itens.
- [x] Desativar por padrão e isolar por atendente/aparelho a opção de usar impressora neste dispositivo.
- [x] Adaptar layout Menuzin aos cupons de cozinha, conta e caixa, mantendo larguras e calibração.
- [x] Unificar prévias e navegador com a impressão térmica; 56 testes e prévias com pedido real validados.
- [x] Aplicar 32 colunas normais / 16 duplas em 55/58 mm a todos os cupons e prévias, preservando 40/20 em 80 mm; 61 testes e 12 prévias validados. Indicação da tela usa a regra compartilhada; conferência autenticada bloqueada por ausência de sessão.
- [x] Cancelar cupons "Na fila"/"Falhou" (um a um e todos) com confirmação na tela.
- [x] Mesas só liberadas pelo pedido dono; banco bloqueia liberação de mesa com pedido aberto e recoloca itens perdidos fora da lixeira.

- [x] Unificar recargas simultâneas por entidade e sessão, compartilhando consultas em andamento; preservar reconferência após eventos e gravações.
- [x] Validar recargas e mudanças concorrentes: 30 testes aprovados, incluindo eventos durante consultas, troca de tenant e itens pendentes.
- [ ] Conferir primeira otimização na loja real — sessão automática indisponível; requer login na prévia.

- [x] Identificar entidade nas notificações e aproveitar atualizações ao vivo; manter fallback para aparelhos antigos, reconexão/foco e reconciliação periódica.
- [x] Separar pedidos ativos do histórico; paginar todos os ativos e conferir pedidos vinculados e anteriormente abertos por ID.
- [x] Carregar vendas e históricos por período com paginação; totais percorrem todas as páginas e fechamento relê todo o turno; índices aplicados e uso confirmado.
- [x] Testar recargas seletivas, históricos e lançamentos pendentes: 39 testes aprovados, compilação sem erros.
- [ ] Conferir atualização entre aparelhos reais e históricos com login — sessão automática não encontra conta do solicitante; aguarda login na prévia.

## Filial Pastelão Sousa
- [x] Loja `/pastelao-sousa-filial` criada com cardápio, 80 mesas, logo próprio e PRO mensal por 30 dias.
- [x] Criar a administradora Ana Kelly (araujioana@gmail.com) na filial pela sessão de Super Admin; vínculo independente confirmado e credenciais provisórias aceitas no login, sem alterar o acesso da matriz.

- [x] Pedidos: Visualizar disponível inclusive para finalizados, com itens históricos, quantidades, valores, observações e adicionais; somente leitura. 9 testes aprovados e compilação válida; computador/celular conferidos com sessão de teste e respostas simuladas, sem gravar pedidos.

- [x] Assinar a plataforma como "Desenvolvido por Carnaúba Code" no login, na barra lateral, no Super Admin e na tela inicial, a partir de um componente único. 7 testes aprovados; login, Super Admin e loja conferidos no navegador com usuário de teste, sem erros de página. Loja descartável e papel temporário de Super Admin removidos depois.
