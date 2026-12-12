-- ============================================================================
-- Importação oficial do cardápio do tenant /piauai
-- Origem: cardapio_piauai_oficial.csv (13 categorias, 100 produtos)
-- Seguro para reexecução (idempotente): cria categorias faltantes e faz
-- INSERT ou UPDATE nos produtos do tenant 'piauai'.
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
  WHERE LOWER(slug) = 'piauai'
  LIMIT 1;

  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Tenant com slug "piauai" não encontrado na tabela public.tenants.';
  END IF;

  -- 1) Criar categorias (se ainda não existirem no tenant)
  FOR r IN
    SELECT * FROM (VALUES
      ('Cuscuz (Milho/Arroz)'),
      ('Tapioca'),
      ('Tapioca Doce'),
      ('Crepioca'),
      ('Crepioca Doce'),
      ('Omelete'),
      ('Diversos'),
      ('Bebidas (Café)'),
      ('Petiscos'),
      ('Bebidas (Bar)'),
      ('Cervejas'),
      ('Drinks'),
      ('Destilados / Doses')
    ) AS t(cat_name)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.categories
      WHERE tenant_id = v_tenant_id AND LOWER(TRIM(name)) = LOWER(TRIM(r.cat_name))
    ) THEN
      INSERT INTO public.categories (tenant_id, name)
      VALUES (v_tenant_id, r.cat_name);
    END IF;
  END LOOP;

  -- 2) Inserir ou atualizar os 100 produtos
  FOR r IN
    SELECT * FROM (VALUES
      -- Cuscuz (Milho/Arroz)
      ('Cuscuz (Milho/Arroz)', '01', 'Cuscuz com Leite de Coco ou Manteiga', 'Opção de massa: Milho ou Arroz', 'un', 7.50::numeric),
      ('Cuscuz (Milho/Arroz)', '02', 'Cuscuz com Carne de Sol', 'Opção de massa: Milho ou Arroz', 'un', 13.50::numeric),
      ('Cuscuz (Milho/Arroz)', '03', 'Cuscuz com Ovo', 'Opção de massa: Milho ou Arroz', 'un', 12.50::numeric),
      ('Cuscuz (Milho/Arroz)', '04', 'Cuscuz com Calabresa', 'Opção de massa: Milho ou Arroz', 'un', 12.50::numeric),
      ('Cuscuz (Milho/Arroz)', '05', 'Cuscuz com Frango', 'Opção de massa: Milho ou Arroz', 'un', 12.50::numeric),
      ('Cuscuz (Milho/Arroz)', '06', 'Cuscuz com Queijo', 'Opção de massa: Milho ou Arroz', 'un', 12.50::numeric),
      ('Cuscuz (Milho/Arroz)', '07', 'Cuscuz com Presunto', 'Opção de massa: Milho ou Arroz', 'un', 12.50::numeric),
      ('Cuscuz (Milho/Arroz)', '08', 'Cuscuz com Requeijão', 'Opção de massa: Milho ou Arroz', 'un', 12.50::numeric),
      ('Cuscuz (Milho/Arroz)', '09', 'Cuscuz com Nata', 'Opção de massa: Milho ou Arroz', 'un', 12.50::numeric),
      ('Cuscuz (Milho/Arroz)', '10', 'Cuscuz com Goiabada e Queijo', 'Opção de massa: Milho ou Arroz', 'un', 15.00::numeric),

      -- Tapioca
      ('Tapioca', '11', 'Tapioca com Manteiga', NULL, 'un', 7.50::numeric),
      ('Tapioca', '12', 'Tapioca com Nata', NULL, 'un', 13.50::numeric),
      ('Tapioca', '13', 'Tapioca com Carne de Sol', NULL, 'un', 15.50::numeric),
      ('Tapioca', '14', 'Tapioca com Queijo', NULL, 'un', 13.50::numeric),
      ('Tapioca', '15', 'Tapioca com Presunto', NULL, 'un', 13.50::numeric),
      ('Tapioca', '16', 'Tapioca com Calabresa', NULL, 'un', 13.50::numeric),
      ('Tapioca', '17', 'Tapioca com Frango', NULL, 'un', 13.50::numeric),
      ('Tapioca', '18', 'Tapioca com Ovo', NULL, 'un', 13.50::numeric),
      ('Tapioca', '19', 'Tapioca com Requeijão', NULL, 'un', 13.50::numeric),
      ('Tapioca', '20', 'Tapioca Rendada', NULL, 'un', 13.50::numeric),

      -- Tapioca Doce
      ('Tapioca Doce', '21', 'Tapioca com Leite Condensado', NULL, 'un', 7.50::numeric),
      ('Tapioca Doce', '22', 'Tapioca com Leite de Coco', NULL, 'un', 7.50::numeric),
      ('Tapioca Doce', '23', 'Tapioca Romeu e Julieta', NULL, 'un', 16.50::numeric),
      ('Tapioca Doce', '24', 'Tapioca com Nutella', NULL, 'un', 14.50::numeric),
      ('Tapioca Doce', '25', 'Tapioca com Doce de Leite', NULL, 'un', 14.00::numeric),
      ('Tapioca Doce', '26', 'Tapioca com Banana e Canela', NULL, 'un', 14.00::numeric),

      -- Crepioca
      ('Crepioca', '27', 'Crepioca Simples', NULL, 'un', 7.50::numeric),
      ('Crepioca', '28', 'Crepioca com Carne de Sol', NULL, 'un', 17.50::numeric),
      ('Crepioca', '29', 'Crepioca com Queijo', NULL, 'un', 14.00::numeric),
      ('Crepioca', '30', 'Crepioca com Frango', NULL, 'un', 14.00::numeric),
      ('Crepioca', '31', 'Crepioca com Calabresa', NULL, 'un', 14.00::numeric),
      ('Crepioca', '32', 'Crepioca com Requeijão', NULL, 'un', 14.00::numeric),
      ('Crepioca', '33', 'Crepioca com Presunto', NULL, 'un', 14.00::numeric),

      -- Crepioca Doce
      ('Crepioca Doce', '34', 'Crepioca de Romeu e Julieta', NULL, 'un', 18.00::numeric),
      ('Crepioca Doce', '35', 'Crepioca com Nutella', NULL, 'un', 16.00::numeric),
      ('Crepioca Doce', '36', 'Crepioca com Doce de Leite', NULL, 'un', 15.00::numeric),
      ('Crepioca Doce', '37', 'Crepioca com Banana e Canela', NULL, 'un', 15.00::numeric),

      -- Omelete
      ('Omelete', '38', 'Omelete Simples', NULL, 'un', 7.50::numeric),
      ('Omelete', '39', 'Omelete com Carne de Sol', NULL, 'un', 16.50::numeric),
      ('Omelete', '40', 'Omelete com Queijo', NULL, 'un', 13.50::numeric),
      ('Omelete', '41', 'Omelete com Frango', NULL, 'un', 13.50::numeric),
      ('Omelete', '42', 'Omelete com Calabresa', NULL, 'un', 13.50::numeric),
      ('Omelete', '43', 'Omelete com Presunto', NULL, 'un', 13.50::numeric),

      -- Diversos
      ('Diversos', '44', 'Pão com Mortadela', NULL, 'un', 7.50::numeric),
      ('Diversos', '45', 'Misto', NULL, 'un', 8.00::numeric),
      ('Diversos', '46', 'Misto com Ovo', NULL, 'un', 10.00::numeric),
      ('Diversos', '47', 'Pão com Queijo', NULL, 'un', 9.00::numeric),
      ('Diversos', '48', 'Pão com Ovo', NULL, 'un', 9.50::numeric),
      ('Diversos', '49', 'Pão com Manteiga', NULL, 'un', 3.00::numeric),
      ('Diversos', '50', 'Pão Completo', NULL, 'un', 23.00::numeric),
      ('Diversos', '51', 'Ovo Frito ou Cozido', NULL, 'un', 4.00::numeric),
      ('Diversos', '52', 'Farofa de Ovo', NULL, 'porção', 10.00::numeric),
      ('Diversos', '53', 'Farofa de Calabresa', NULL, 'porção', 12.00::numeric),

      -- Bebidas (Café)
      ('Bebidas (Café)', '54', 'Café Simples', NULL, 'un', 5.00::numeric),
      ('Bebidas (Café)', '55', 'Café com Leite', NULL, 'un', 5.00::numeric),
      ('Bebidas (Café)', '56', 'Achocolatado Quente/Gelado', NULL, 'un', 6.50::numeric),
      ('Bebidas (Café)', '57', 'Sucos', 'Ver opções do dia', 'un', 6.00::numeric),
      ('Bebidas (Café)', '58', 'Suco de Laranja', NULL, 'un', 7.00::numeric),
      ('Bebidas (Café)', '59', 'Água com Gás', NULL, 'un', 4.00::numeric),
      ('Bebidas (Café)', '60', 'Água sem Gás', NULL, 'un', 3.50::numeric),

      -- Petiscos
      ('Petiscos', NULL, 'Tigelinha de Camarão', 'Tiras de pastel com camarão ao molho cremoso', 'porção', 35.00::numeric),
      ('Petiscos', NULL, 'Batata Frita', '350g', '350g', 20.00::numeric),
      ('Petiscos', NULL, 'Batata Frita com Bacon e Queijo', '350g', '350g', 25.00::numeric),
      ('Petiscos', NULL, 'Batata Frita e Calabresa', NULL, 'porção', 28.00::numeric),
      ('Petiscos', NULL, 'Calabresa', 'Acompanha vinagrete e farofa', 'porção', 25.00::numeric),
      ('Petiscos', NULL, 'Tirinhas de Carne com Fritas', NULL, 'porção', 45.00::numeric),
      ('Petiscos', NULL, 'Camarão Alho e Óleo', NULL, 'porção', 45.00::numeric),
      ('Petiscos', NULL, 'Queijo de Coalho Assado', 'Com melado de cana', 'porção', 18.00::numeric),

      -- Bebidas (Bar)
      ('Bebidas (Bar)', NULL, 'Água Mineral', NULL, 'un', 3.50::numeric),
      ('Bebidas (Bar)', NULL, 'Água com Gás', NULL, 'un', 4.00::numeric),
      ('Bebidas (Bar)', NULL, 'Refrigerante Lata', NULL, 'lata', 6.00::numeric),
      ('Bebidas (Bar)', NULL, 'Coco', NULL, 'un', 5.00::numeric),
      ('Bebidas (Bar)', NULL, 'Red Bull', NULL, 'lata', 15.00::numeric),
      ('Bebidas (Bar)', NULL, 'Ice', NULL, 'long neck', 10.00::numeric),

      -- Cervejas
      ('Cervejas', NULL, 'Skol', '600ml', '600ml', 11.00::numeric),
      ('Cervejas', NULL, 'Stella Artois', '600ml', '600ml', 15.00::numeric),
      ('Cervejas', NULL, 'Stella Artois Gold', '600ml', '600ml', 16.00::numeric),
      ('Cervejas', NULL, 'Heineken', '600ml', '600ml', 15.00::numeric),
      ('Cervejas', NULL, 'Spaten', '600ml', '600ml', 13.00::numeric),
      ('Cervejas', NULL, 'Amstel', '600ml', '600ml', 11.00::numeric),
      ('Cervejas', NULL, 'Stella Artois Gold Long Neck', NULL, 'long neck', 11.00::numeric),
      ('Cervejas', NULL, 'Corona Long Neck', NULL, 'long neck', 10.00::numeric),
      ('Cervejas', NULL, 'Corona Long Neck Zero Álcool', NULL, 'long neck', 10.00::numeric),
      ('Cervejas', NULL, 'Heineken Long Neck Zero Álcool', NULL, 'long neck', 10.00::numeric),

      -- Drinks
      ('Drinks', NULL, 'Caipirinha / Caipiroska', NULL, 'un', 13.00::numeric),
      ('Drinks', NULL, 'Caipifruta', NULL, 'un', 16.00::numeric),
      ('Drinks', NULL, 'Frozen de Fruta', NULL, 'un', 18.00::numeric),
      ('Drinks', NULL, 'Drink PiaUai', 'Destilado à sua escolha, melado de cana, caju e limão', 'un', 20.00::numeric),
      ('Drinks', NULL, 'Drink Licor 43', 'Licor 43, suco de limão e vodka', 'un', 25.00::numeric),

      -- Destilados / Doses
      ('Destilados / Doses', NULL, '51 Mel e Limão', NULL, 'dose', 7.00::numeric),
      ('Destilados / Doses', NULL, 'Ypióca Ouro', NULL, 'dose', 7.00::numeric),
      ('Destilados / Doses', NULL, 'Vodka Smirnoff', NULL, 'dose', 10.00::numeric),
      ('Destilados / Doses', NULL, 'Campari', NULL, 'dose', 10.00::numeric),
      ('Destilados / Doses', NULL, 'Red Label', NULL, 'dose', 12.00::numeric),
      ('Destilados / Doses', NULL, 'Old Parr', NULL, 'dose', 16.00::numeric),
      ('Destilados / Doses', NULL, 'Licor 43', NULL, 'dose', 16.00::numeric),
      ('Destilados / Doses', NULL, 'Lira', NULL, 'dose', 10.00::numeric),
      ('Destilados / Doses', NULL, 'Dona Banana', NULL, 'dose', 10.00::numeric),
      ('Destilados / Doses', NULL, 'Tequila', NULL, 'dose', 16.00::numeric),
      ('Destilados / Doses', NULL, 'Gin', NULL, 'dose', 16.00::numeric)
    ) AS p(cat_name, search_code, prod_name, prod_desc, prod_unit, prod_price)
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
        search_code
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
        r.search_code
      );
    ELSE
      UPDATE public.products
      SET
        description = COALESCE(r.prod_desc, description),
        price = r.prod_price,
        unit = r.prod_unit,
        search_code = COALESCE(r.search_code, search_code)
      WHERE id = v_prod_id;
    END IF;
  END LOOP;
END $$;
