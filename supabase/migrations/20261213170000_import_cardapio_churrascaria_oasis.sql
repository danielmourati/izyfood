-- ============================================================================
-- Importação oficial do cardápio do tenant /churrascaria-oasis
-- Origem: cardapio_churrascaria_oasis.csv (13 categorias, 169 produtos)
-- Seguro para reexecução (idempotente): cria categorias faltantes e faz
-- INSERT ou UPDATE nos produtos do tenant 'churrascaria-oasis'.
-- ============================================================================

DO $$
DECLARE
  v_tenant_id UUID;
  v_cat_id UUID;
  v_prod_id UUID;
  r RECORD;
BEGIN
  SELECT id INTO v_tenant_id
  FROM public.tenants
  WHERE LOWER(slug) = 'churrascaria-oasis'
  LIMIT 1;

  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Tenant com slug "churrascaria-oasis" não encontrado na tabela public.tenants.';
  END IF;

  -- 1) Criar categorias (se ainda não existirem no tenant)
  FOR r IN
    SELECT * FROM (VALUES
      ('Carnes', 1),
      ('Pastéis', 2),
      ('Caldos', 3),
      ('Tira Gosto', 4),
      ('Porções', 5),
      ('Sandubas Tradicionais', 6),
      ('Sandubas de Filé', 7),
      ('Sandubas de Frango', 8),
      ('Bebidas', 9),
      ('Sucos Grupo 1', 10),
      ('Sucos Grupo 2', 11),
      ('Cervejas', 12),
      ('Doses', 13)
    ) AS t(cat_name, cat_order)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.categories
      WHERE tenant_id = v_tenant_id AND LOWER(TRIM(name)) = LOWER(TRIM(r.cat_name))
    ) THEN
      INSERT INTO public.categories (tenant_id, name, order_index)
      VALUES (v_tenant_id, r.cat_name, r.cat_order);
    END IF;
  END LOOP;

  -- 2) Inserir ou atualizar os 169 produtos
  FOR r IN
    SELECT * FROM (VALUES
      -- Carnes
      ('Carnes', '01', 'PICANHA ARGENTINA (300g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '300g', 83.00::numeric, 1),
      ('Carnes', '01', 'PICANHA ARGENTINA (500g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '500g', 127.50::numeric, 2),
      ('Carnes', '01', 'PICANHA ARGENTINA (800g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '800g', 210.00::numeric, 3),
      ('Carnes', '01', 'PICANHA ARGENTINA (1kg)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '1kg', 255.00::numeric, 4),
      ('Carnes', '02', 'PICANHA NACIONAL (300g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '300g', 77.00::numeric, 5),
      ('Carnes', '02', 'PICANHA NACIONAL (500g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '500g', 115.00::numeric, 6),
      ('Carnes', '02', 'PICANHA NACIONAL (800g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '800g', 195.00::numeric, 7),
      ('Carnes', '02', 'PICANHA NACIONAL (1kg)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '1kg', 237.00::numeric, 8),
      ('Carnes', '03', 'PICANHA DE CARNEIRO (300g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '300g', 83.00::numeric, 9),
      ('Carnes', '03', 'PICANHA DE CARNEIRO (500g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '500g', 127.50::numeric, 10),
      ('Carnes', '03', 'PICANHA DE CARNEIRO (800g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '800g', 210.00::numeric, 11),
      ('Carnes', '03', 'PICANHA DE CARNEIRO (1kg)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '1kg', 255.00::numeric, 12),
      ('Carnes', '04', 'COSTELA DE CARNEIRO (300g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '300g', 73.00::numeric, 13),
      ('Carnes', '04', 'COSTELA DE CARNEIRO (500g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '500g', 113.00::numeric, 14),
      ('Carnes', '04', 'COSTELA DE CARNEIRO (800g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '800g', 186.00::numeric, 15),
      ('Carnes', '04', 'COSTELA DE CARNEIRO (1kg)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '1kg', 227.00::numeric, 16),
      ('Carnes', '05', 'FILÉ MIGNON (300g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '300g', 77.00::numeric, 17),
      ('Carnes', '05', 'FILÉ MIGNON (500g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '500g', 115.00::numeric, 18),
      ('Carnes', '05', 'FILÉ MIGNON (800g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '800g', 195.00::numeric, 19),
      ('Carnes', '05', 'FILÉ MIGNON (1kg)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '1kg', 237.00::numeric, 20),
      ('Carnes', '06', 'CONTRAFILÉ (300g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '300g', 70.00::numeric, 21),
      ('Carnes', '06', 'CONTRAFILÉ (500g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '500g', 110.00::numeric, 22),
      ('Carnes', '06', 'CONTRAFILÉ (800g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '800g', 180.00::numeric, 23),
      ('Carnes', '06', 'CONTRAFILÉ (1kg)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '1kg', 220.00::numeric, 24),
      ('Carnes', '07', 'COSTELA DE PORCO (300g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '300g', 65.00::numeric, 25),
      ('Carnes', '07', 'COSTELA DE PORCO (500g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '500g', 104.00::numeric, 26),
      ('Carnes', '07', 'COSTELA DE PORCO (800g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '800g', 140.00::numeric, 27),
      ('Carnes', '07', 'COSTELA DE PORCO (1kg)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '1kg', 150.00::numeric, 28),
      ('Carnes', '08', 'PICANHA SUÍNA (300g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '300g', 65.00::numeric, 29),
      ('Carnes', '08', 'PICANHA SUÍNA (500g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '500g', 104.00::numeric, 30),
      ('Carnes', '08', 'PICANHA SUÍNA (800g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '800g', 140.00::numeric, 31),
      ('Carnes', '08', 'PICANHA SUÍNA (1kg)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '1kg', 160.00::numeric, 32),
      ('Carnes', '09', 'CHURRASCO MISTO (300g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '300g', 65.00::numeric, 33),
      ('Carnes', '09', 'CHURRASCO MISTO (500g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '500g', 104.00::numeric, 34),
      ('Carnes', '09', 'CHURRASCO MISTO (800g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '800g', 140.00::numeric, 35),
      ('Carnes', '09', 'CHURRASCO MISTO (1kg)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '1kg', 160.00::numeric, 36),
      ('Carnes', NULL, 'FILÉ DE FRANGO (300g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '300g', 63.00::numeric, 37),
      ('Carnes', NULL, 'FILÉ DE FRANGO (500g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '500g', 98.00::numeric, 38),
      ('Carnes', NULL, 'FILÉ DE FRANGO (800g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '800g', 120.00::numeric, 39),
      ('Carnes', NULL, 'FILÉ DE FRANGO (1kg)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '1kg', 158.00::numeric, 40),
      ('Carnes', NULL, 'CARNE DE SOL (300g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '300g', 70.00::numeric, 41),
      ('Carnes', NULL, 'CARNE DE SOL (500g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '500g', 110.00::numeric, 42),
      ('Carnes', NULL, 'CARNE DE SOL (800g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '800g', 180.00::numeric, 43),
      ('Carnes', NULL, 'CARNE DE SOL (1kg)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '1kg', 220.00::numeric, 44),
      ('Carnes', NULL, 'MAMINHA BOVINA (300g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '300g', 65.00::numeric, 45),
      ('Carnes', NULL, 'MAMINHA BOVINA (500g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '500g', 104.00::numeric, 46),
      ('Carnes', NULL, 'MAMINHA BOVINA (800g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '800g', 148.00::numeric, 47),
      ('Carnes', NULL, 'MAMINHA BOVINA (1kg)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '1kg', 160.00::numeric, 48),
      ('Carnes', NULL, 'FRALDINHA BOVINA (300g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '300g', 60.00::numeric, 49),
      ('Carnes', NULL, 'FRALDINHA BOVINA (500g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '500g', 94.00::numeric, 50),
      ('Carnes', NULL, 'FRALDINHA BOVINA (800g)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '800g', 140.00::numeric, 51),
      ('Carnes', NULL, 'FRALDINHA BOVINA (1kg)', 'Arroz à grega ou arroz branco ou Maria Isabel ou baião de dois ou feijão tropeiro, vinagrete, maionese ou salada crua e farofa.', '1kg', 152.00::numeric, 52),

      -- Pastéis
      ('Pastéis', NULL, 'BANANA COM CHOCOLATE', NULL, 'un', 14.00::numeric, 1),
      ('Pastéis', NULL, 'CARNE DE SOL COM CATUPIRY', NULL, 'un', 13.00::numeric, 2),
      ('Pastéis', NULL, 'CAMARÃO COM CATUPIRY', NULL, 'un', 15.00::numeric, 3),
      ('Pastéis', NULL, 'FRANGO COM QUEIJO', NULL, 'un', 15.00::numeric, 4),
      ('Pastéis', NULL, 'CARNE DE SOL COM BANANA', NULL, 'un', 12.00::numeric, 5),
      ('Pastéis', NULL, 'QUEIJO', NULL, 'un', 15.00::numeric, 6),
      ('Pastéis', NULL, 'CARNE', NULL, 'un', 15.00::numeric, 7),
      ('Pastéis', NULL, 'FRANGO COM CATUPIRY', NULL, 'un', 15.00::numeric, 8),

      -- Caldos
      ('Caldos', NULL, 'CALDO DE CARNE', NULL, 'porção', 12.00::numeric, 1),
      ('Caldos', NULL, 'CALDO DE PEIXE', NULL, 'porção', 15.00::numeric, 2),
      ('Caldos', NULL, 'CALDO DE MOCOTÓ', NULL, 'porção', 15.00::numeric, 3),
      ('Caldos', NULL, 'CALDO DE MACAXEIRA', NULL, 'porção', 15.00::numeric, 4),

      -- Tira Gosto
      ('Tira Gosto', NULL, 'FILÉ TRINCHADO', 'Filé mignon (350g), batata frita (400g), farofa, alface, cebola e tomate.', 'porção', 50.00::numeric, 1),
      ('Tira Gosto', NULL, 'FILÉ C/ FRITAS', 'Filé mignon (350g), batata frita (400g), farofa, alface, cebola e tomate.', 'porção', 75.00::numeric, 2),
      ('Tira Gosto', NULL, 'CARNE DE SOL C/ FRITAS', 'Carne de sol (350g), batata frita (400g), farofa, alface e tomate.', 'porção', 68.00::numeric, 3),
      ('Tira Gosto', NULL, 'CALABRESA ACEBOLADA C/ FRITAS', 'Calabresa (350g), batata frita (400g), farofa, alface, cebola e tomate.', 'porção', 55.00::numeric, 4),
      ('Tira Gosto', NULL, 'TOSCANA', 'Unidade, farofa e vinagrete.', 'un', 6.00::numeric, 5),
      ('Tira Gosto', NULL, 'PASTEIZINHO', 'Sabores variados (6 unidades).', '6 un', 0.00::numeric, 6), -- ATENÇÃO: preço ausente no CSV
      ('Tira Gosto', '21', 'CORAÇÃO DE FRANGO', 'Coração (30 unidades), farofa e vinagrete.', '30 un', 34.00::numeric, 7),
      ('Tira Gosto', '23', 'FILÉ AO MOLHO MADEIRA', 'Filé mignon (350g), farofa, alface, cebola, tomate e molho madeira.', 'porção', 60.00::numeric, 8),
      ('Tira Gosto', '24', 'FILÉ C/ MACAXEIRA FRITA', 'Filé mignon (350g), macaxeira frita (400g), farofa, alface, cebola e tomate.', 'porção', 75.00::numeric, 9),
      ('Tira Gosto', '25', 'CARNE DE SOL C/ MACAXEIRA FRITA', 'Carne de sol (350g), macaxeira frita (400g), farofa, alface, cebola e tomate.', 'porção', 65.00::numeric, 10),

      -- Porções
      ('Porções', '26', 'ARROZ BRANCO (Meia)', NULL, 'meia', 6.00::numeric, 1),
      ('Porções', '26', 'ARROZ BRANCO (Inteira)', NULL, 'inteira', 12.00::numeric, 2),
      ('Porções', '27', 'ARROZ MARIA ISABEL (Meia)', NULL, 'meia', 11.50::numeric, 3),
      ('Porções', '27', 'ARROZ MARIA ISABEL (Inteira)', NULL, 'inteira', 23.00::numeric, 4),
      ('Porções', '28', 'BAIÃO DE DOIS (Meia)', NULL, 'meia', 13.00::numeric, 5),
      ('Porções', '28', 'BAIÃO DE DOIS (Inteira)', NULL, 'inteira', 26.00::numeric, 6),
      ('Porções', '29', 'FEIJÃO TROPEIRO (Meia)', NULL, 'meia', 13.00::numeric, 7),
      ('Porções', '29', 'FEIJÃO TROPEIRO (Inteira)', NULL, 'inteira', 26.00::numeric, 8),
      ('Porções', '30', 'BATATA FRITA COM MOLHO ROSÉ (400G)', NULL, '400g', 28.00::numeric, 9),
      ('Porções', '31', 'VINAGRETE', NULL, 'porção', 4.00::numeric, 10),
      ('Porções', '32', 'SALADA CRUA', NULL, 'porção', 12.00::numeric, 11),
      ('Porções', '33', 'SALADA C/ MAIONESE', NULL, 'porção', 14.00::numeric, 12),
      ('Porções', '34', 'FAROFA', NULL, 'porção', 4.00::numeric, 13),
      ('Porções', '35', 'MACAXEIRA FRITA (400G)', NULL, '400g', 30.00::numeric, 14),
      ('Porções', '36', 'MACAXEIRA COZIDA (400G)', NULL, '400g', 30.00::numeric, 15),
      ('Porções', '37', 'TORRESMO (P)', NULL, 'P', 15.00::numeric, 16),
      ('Porções', '38', 'TORRESMO (G)', NULL, 'G', 28.00::numeric, 17),

      -- Sandubas Tradicionais
      ('Sandubas Tradicionais', '39', 'MISTO', 'Queijo e presunto.', 'un', 10.00::numeric, 1),
      ('Sandubas Tradicionais', '40', 'QUEIJO QUENTE', '2 queijos.', 'un', 10.00::numeric, 2),
      ('Sandubas Tradicionais', '41', 'HAMBÚRGUER', 'Hambúrguer de carne e salada.', 'un', 17.00::numeric, 3),
      ('Sandubas Tradicionais', '42', 'X-BURGUER', 'Hambúrguer de carne, queijo e salada.', 'un', 19.00::numeric, 4),
      ('Sandubas Tradicionais', '43', 'BAURU', 'Hambúrguer de carne, queijo, presunto e salada.', 'un', 22.00::numeric, 5),
      ('Sandubas Tradicionais', '45', 'X-EGGS', 'Hambúrguer de carne, queijo, presunto, ovo, bacon e salada.', 'un', 27.00::numeric, 6),
      ('Sandubas Tradicionais', '46', 'X-EGGS BACON', 'Hambúrguer de carne, queijo, ovo, bacon e salada.', 'un', 26.00::numeric, 7),
      ('Sandubas Tradicionais', '47', 'X-EGGS CALABRESA', 'Hambúrguer de carne, queijo, ovo, calabresa e salada.', 'un', 26.00::numeric, 8),
      ('Sandubas Tradicionais', '48', 'X-BACON', 'Hambúrguer de carne, queijo, presunto, bacon e salada.', 'un', 20.00::numeric, 9),
      ('Sandubas Tradicionais', '49', 'X-CALABRESA', 'Hambúrguer de carne, queijo, presunto, calabresa e salada.', 'un', 20.00::numeric, 10),
      ('Sandubas Tradicionais', '50', 'LANCHÃO', 'Hambúrguer de carne, queijo, presunto, ovo, bacon, calabresa e salada.', 'un', 32.00::numeric, 11),

      -- Sandubas de Filé
      ('Sandubas de Filé', '53', 'X-FILÉ', 'Filé mignon, queijo e salada.', 'un', 28.00::numeric, 1),
      ('Sandubas de Filé', '54', 'BAURU DE FILÉ', 'Filé mignon, queijo, presunto e salada.', 'un', 30.00::numeric, 2),
      ('Sandubas de Filé', '55', 'FILÉ C/ OVO', 'Filé mignon, queijo, ovo e salada.', 'un', 33.00::numeric, 3),
      ('Sandubas de Filé', '56', 'FILÉ C/ BACON', 'Filé mignon, queijo, bacon e salada.', 'un', 34.00::numeric, 4),
      ('Sandubas de Filé', '57', 'FILÉ C/ CALABRESA', 'Filé mignon, queijo, calabresa e salada.', 'un', 33.00::numeric, 5),
      ('Sandubas de Filé', '58', 'X-Y DE FILÉ', 'Filé mignon, queijo, presunto, ovo, bacon e salada.', 'un', 36.00::numeric, 6),

      -- Sandubas de Frango
      ('Sandubas de Frango', '59', 'HAMBÚRGUER DE FRANGO', 'Hambúrguer de frango e salada.', 'un', 15.00::numeric, 1),
      ('Sandubas de Frango', '61', 'BAURU DE FRANGO', 'Filé de frango, queijo, presunto e salada.', 'un', 19.00::numeric, 2),
      ('Sandubas de Frango', '62', 'X-EGGS DE FRANGO', 'Filé de frango, queijo, presunto, ovo e salada.', 'un', 24.00::numeric, 3),
      ('Sandubas de Frango', '63', 'FILÉ DE FRANGO C/ BACON', 'Hambúrguer de frango, queijo, bacon e salada.', 'un', 23.00::numeric, 4),
      ('Sandubas de Frango', '64', 'FRANGO C/ CALABRESA', 'Filé de frango, queijo, bacon e salada.', 'un', 23.00::numeric, 5),

      -- Bebidas
      ('Bebidas', '66', 'ÁGUA S/ GÁS', NULL, 'un', 4.90::numeric, 1),
      ('Bebidas', '67', 'ÁGUA C/ GÁS', NULL, 'un', 4.80::numeric, 2),
      ('Bebidas', '69', 'COCA-COLA 1L', NULL, '1L', 12.00::numeric, 3),
      ('Bebidas', '70', 'COCA-COLA 2L', NULL, '2L', 19.90::numeric, 4),
      ('Bebidas', '71', 'COCA-COLA KS', NULL, 'KS', 5.00::numeric, 5),
      ('Bebidas', '72', 'CAJUÍNA (500ML)', NULL, '500ml', 12.00::numeric, 6),
      ('Bebidas', '73', 'ÁGUA DE COCO (500ML)', NULL, '500ml', 9.00::numeric, 7),
      ('Bebidas', '76', 'GUARANÁ 1L', NULL, '1L', 10.00::numeric, 8),
      ('Bebidas', '77', 'GUARANÁ 2L', NULL, '2L', 16.00::numeric, 9),
      ('Bebidas', '78', 'REFRIGERANTES LATA', NULL, 'lata', 7.00::numeric, 10),
      ('Bebidas', '79', 'H2OH!', NULL, 'un', 7.50::numeric, 11),

      -- Sucos Grupo 1
      ('Sucos Grupo 1', '82', 'SUCO DE ACEROLA (300ml)', NULL, '300ml', 6.50::numeric, 1),
      ('Sucos Grupo 1', '82', 'SUCO DE ACEROLA (Jarra 1L)', NULL, 'jarra 1L', 18.00::numeric, 2),
      ('Sucos Grupo 1', '83', 'SUCO DE GOIABA (300ml)', NULL, '300ml', 6.50::numeric, 3),
      ('Sucos Grupo 1', '83', 'SUCO DE GOIABA (Jarra 1L)', NULL, 'jarra 1L', 18.00::numeric, 4),
      ('Sucos Grupo 1', '84', 'SUCO DE ABACAXI (300ml)', NULL, '300ml', 6.50::numeric, 5),
      ('Sucos Grupo 1', '84', 'SUCO DE ABACAXI (Jarra 1L)', NULL, 'jarra 1L', 18.00::numeric, 6),
      ('Sucos Grupo 1', '85', 'SUCO DE TAMARINDO (300ml)', NULL, '300ml', 6.00::numeric, 7),
      ('Sucos Grupo 1', '85', 'SUCO DE TAMARINDO (Jarra 1L)', NULL, 'jarra 1L', 17.00::numeric, 8),
      ('Sucos Grupo 1', '86', 'SUCO DE MAMÃO (300ml)', NULL, '300ml', 6.00::numeric, 9),
      ('Sucos Grupo 1', '86', 'SUCO DE MAMÃO (Jarra 1L)', NULL, 'jarra 1L', 17.00::numeric, 10),
      ('Sucos Grupo 1', '87', 'SUCO DE MELÃO (300ml)', NULL, '300ml', 6.00::numeric, 11),
      ('Sucos Grupo 1', '87', 'SUCO DE MELÃO (Jarra 1L)', NULL, 'jarra 1L', 17.00::numeric, 12),

      -- Sucos Grupo 2
      ('Sucos Grupo 2', '88', 'SUCO DE AÇAÍ (300ml)', NULL, '300ml', 7.80::numeric, 1),
      ('Sucos Grupo 2', '88', 'SUCO DE AÇAÍ (Jarra 1L)', NULL, 'jarra 1L', 20.00::numeric, 2),
      ('Sucos Grupo 2', '89', 'SUCO DE CUPUAÇU (300ml)', NULL, '300ml', 7.80::numeric, 3),
      ('Sucos Grupo 2', '89', 'SUCO DE CUPUAÇU (Jarra 1L)', NULL, 'jarra 1L', 20.00::numeric, 4),
      ('Sucos Grupo 2', '90', 'SUCO DE MARACUJÁ (300ml)', NULL, '300ml', 7.50::numeric, 5),
      ('Sucos Grupo 2', '90', 'SUCO DE MARACUJÁ (Jarra 1L)', NULL, 'jarra 1L', 20.00::numeric, 6),
      ('Sucos Grupo 2', '91', 'SUCO DE BACURI (300ml)', NULL, '300ml', 7.80::numeric, 7),
      ('Sucos Grupo 2', '91', 'SUCO DE BACURI (Jarra 1L)', NULL, 'jarra 1L', 20.00::numeric, 8),
      ('Sucos Grupo 2', '92', 'SUCO DE GRAVIOLA (300ml)', NULL, '300ml', 7.80::numeric, 9),
      ('Sucos Grupo 2', '92', 'SUCO DE GRAVIOLA (Jarra 1L)', NULL, 'jarra 1L', 20.00::numeric, 10),
      ('Sucos Grupo 2', '93', 'SUCO DE MORANGO (300ml)', NULL, '300ml', 7.80::numeric, 11),
      ('Sucos Grupo 2', '93', 'SUCO DE MORANGO (Jarra 1L)', NULL, 'jarra 1L', 20.00::numeric, 12),
      ('Sucos Grupo 2', '94', 'SUCO DE CAJÁ (300ml)', NULL, '300ml', 7.80::numeric, 13),
      ('Sucos Grupo 2', '94', 'SUCO DE CAJÁ (Jarra 1L)', NULL, 'jarra 1L', 20.00::numeric, 14),
      ('Sucos Grupo 2', '95', 'SUCO DE LARANJA (300ml)', NULL, '300ml', 7.50::numeric, 15),
      ('Sucos Grupo 2', '95', 'SUCO DE LARANJA (Jarra 1L)', NULL, 'jarra 1L', 20.00::numeric, 16),

      -- Cervejas
      ('Cervejas', '92', 'ANTARCTICA ORIGINAL', NULL, '600ml', 14.90::numeric, 1),
      ('Cervejas', '93', 'SPATEN', NULL, '600ml', 14.90::numeric, 2),
      ('Cervejas', '94', 'STELLA ARTOIS', NULL, '600ml', 15.90::numeric, 3),
      ('Cervejas', '94', 'STELLA PURE GOLD', NULL, '600ml', 19.90::numeric, 4),
      ('Cervejas', '94', 'BRAHMA CHOPP', NULL, '600ml', 11.90::numeric, 5),
      ('Cervejas', '95', 'BRAHMA DUPLO MALTE', NULL, '600ml', 12.90::numeric, 6),
      ('Cervejas', '96', 'SKOL (600ML)', NULL, '600ml', 12.90::numeric, 7),
      ('Cervejas', '98', 'HEINEKEN (600ML)', NULL, '600ml', 18.90::numeric, 8),

      -- Doses
      ('Doses', '101', 'RUM MONTILLA', NULL, 'dose', 7.00::numeric, 1),
      ('Doses', '102', 'MARTINI BIANCO / ROSATO', NULL, 'dose', 10.00::numeric, 2),
      ('Doses', '103', 'VODKA ORLOFF', NULL, 'dose', 7.00::numeric, 3),
      ('Doses', '104', 'CAMPARI', NULL, 'dose', 10.00::numeric, 4),
      ('Doses', '105', 'TAÇA DE VINHO', NULL, 'taça', 10.00::numeric, 5),
      ('Doses', '106', 'WHISKY TEACHER''S', NULL, 'dose', 12.00::numeric, 6),
      ('Doses', '107', 'WHISKY JOHNNIE WALKER RED', NULL, 'dose', 15.00::numeric, 7),
      ('Doses', '108', 'BLACK & WHITE', NULL, 'dose', 12.00::numeric, 8),
      ('Doses', '109', 'OLD PARR', NULL, 'dose', 17.00::numeric, 9)
    ) AS p(cat_name, search_code, prod_name, prod_desc, prod_unit, prod_price, prod_order)
  LOOP
    SELECT id INTO v_cat_id
    FROM public.categories
    WHERE tenant_id = v_tenant_id
      AND LOWER(TRIM(name)) = LOWER(TRIM(r.cat_name))
    LIMIT 1;

    SELECT id INTO v_prod_id
    FROM public.products
    WHERE tenant_id = v_tenant_id
      AND category_id = v_cat_id
      AND LOWER(TRIM(name)) = LOWER(TRIM(r.prod_name))
    LIMIT 1;

    IF v_prod_id IS NULL THEN
      INSERT INTO public.products (
        tenant_id,
        category_id,
        name,
        description,
        price,
        type,
        unit,
        stock,
        control_stock,
        search_code,
        order_index
      ) VALUES (
        v_tenant_id,
        v_cat_id,
        r.prod_name,
        r.prod_desc,
        r.prod_price,
        'unit',
        r.prod_unit,
        0,
        false,
        r.search_code,
        r.prod_order
      );
    ELSE
      UPDATE public.products
      SET
        description = COALESCE(r.prod_desc, description),
        price = r.prod_price,
        unit = r.prod_unit,
        search_code = COALESCE(r.search_code, search_code),
        order_index = r.prod_order
      WHERE id = v_prod_id;
    END IF;
  END LOOP;

  RAISE NOTICE 'Cardápio /churrascaria-oasis importado com sucesso (13 categorias, 169 produtos).';
END $$;
