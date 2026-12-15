-- ============================================================================
-- Sincronização diferencial do cardápio do tenant /pizzaria-oasis
-- Origem: cardapio_pizzaria_restaurante_oasis_beira_rio.csv vs banco atual
-- Seguro para reexecução (idempotente): insere apenas 4 categorias faltantes,
-- atualiza 25 produtos divergentes e insere 54 novos produtos faltantes.
-- Categorias exclusivas do banco (Crepes, Filé, Lasanhas) são preservadas.
-- ============================================================================

DO $$
DECLARE
  v_tenant_id UUID;
  v_cat_id UUID;
  v_cat_porcoes_extras UUID;
  v_cat_sucos_g1 UUID;
  r RECORD;
BEGIN
  SELECT id INTO v_tenant_id
  FROM public.tenants
  WHERE LOWER(slug) = 'pizzaria-oasis'
  LIMIT 1;

  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Tenant com slug "pizzaria-oasis" não encontrado na tabela public.tenants.';
  END IF;

  -- 1) Inserir apenas as 4 categorias faltantes
  FOR r IN
    SELECT * FROM (VALUES
      ('Carnes e Frango'),
      ('Peixes e Mariscos'),
      ('Porções Extras'),
      ('Coquetéis')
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

  SELECT id INTO v_cat_porcoes_extras
  FROM public.categories
  WHERE tenant_id = v_tenant_id AND LOWER(TRIM(name)) = LOWER('Porções Extras')
  LIMIT 1;

  SELECT id INTO v_cat_sucos_g1
  FROM public.categories
  WHERE tenant_id = v_tenant_id AND LOWER(TRIM(name)) = LOWER('Sucos Grupo 1')
  LIMIT 1;

  -- 2) Atualizar apenas os 25 produtos existentes com diferenças
  -- 2.1) Pizzas (5 ajustes de nome, preço base B ou descrição)
  UPDATE public.products
  SET name = 'À BOLONHESA'
  WHERE id = '9ad372e5-ca63-4578-719f-d079c957dea3'::uuid AND tenant_id = v_tenant_id;
  UPDATE public.products
  SET price = 33.00::numeric
  WHERE id = '85bd62af-75a1-afc6-63ff-f0cc64c2865e'::uuid AND tenant_id = v_tenant_id;
  UPDATE public.products
  SET description = 'Molho de tomate, mussarela, calabresa, ovo, bacon, presunto, cebola, pimentão, azeitona, milho, tomate e orégano.'
  WHERE id = 'caa6a628-212e-b1a4-7619-3cac7655cb40'::uuid AND tenant_id = v_tenant_id;
  UPDATE public.products
  SET description = 'Molho de tomate, mussarela, bacon em cubos, cebola, orégano, palmito e milho.'
  WHERE id = '8d82e18c-e390-1293-9952-5747ddd42f0a'::uuid AND tenant_id = v_tenant_id;
  UPDATE public.products
  SET description = 'Molho de tomate, mussarela, tomate, cebola, pimentão, azeitona preta, champignon e orégano.'
  WHERE id = '9aeaa69c-d44f-ca89-fb5a-8725bdd6f4b1'::uuid AND tenant_id = v_tenant_id;

  -- 2.2) Demais categorias (20 ajustes de nome, preço, descrição ou categoria)
  -- [Macarronadas] ESPAGUETE À MODA DA CASA
  UPDATE public.products
  SET price = 42.90::numeric, description = 'Camarão, molho branco ou bolonhesa, cheiro-verde, ovos cozidos, bacon em cubos e mussarela.'
  WHERE id = 'cb0c0173-7c31-b47f-bcbd-f1b06a2ef96e'::uuid AND tenant_id = v_tenant_id;
  -- [Macarronadas] ESPAGUETE AMATRICIANO
  UPDATE public.products
  SET price = 42.90::numeric
  WHERE id = '6fa40198-8c9d-e82e-ee50-927c71da4e31'::uuid AND tenant_id = v_tenant_id;
  -- [Macarronadas] ESPAGUETE À BOLONHESA
  UPDATE public.products
  SET description = 'Molho bolonhesa e mussarela.'
  WHERE id = 'a37dd610-1bf4-fc37-2a91-19507f06ca7f'::uuid AND tenant_id = v_tenant_id;
  -- [Macarronadas] ESPAGUETE DE CAMARÃO
  UPDATE public.products
  SET price = 40.90::numeric, description = 'Camarão, molho branco ou bolonhesa, cheiro-verde, creme de leite e queijo mussarela.'
  WHERE id = '3814f99d-ec91-47a3-c807-188ddb5079b1'::uuid AND tenant_id = v_tenant_id;
  -- [Porções Extras] ARROZ BRANCO
  UPDATE public.products
  SET category_id = v_cat_porcoes_extras, name = 'ARROZ BRANCO', price = 8.00::numeric
  WHERE id = '33d0a472-acc4-3ac3-cd5a-311683add2aa'::uuid AND tenant_id = v_tenant_id;
  -- [Refrigerantes] COCA-COLA 2L
  UPDATE public.products
  SET price = 20.00::numeric
  WHERE id = 'c977e097-06a5-d8d1-cb97-df3dbbd04919'::uuid AND tenant_id = v_tenant_id;
  -- [Refrigerantes] GUARANÁ ANTARCTICA 2L
  UPDATE public.products
  SET price = 17.00::numeric
  WHERE id = '0e8d25cf-4db9-5fe3-0791-e29b22679e22'::uuid AND tenant_id = v_tenant_id;
  -- [Refrigerantes] H2OH! (500ML)
  UPDATE public.products
  SET price = 7.00::numeric
  WHERE id = 'ddbdba56-6c54-8b70-0ff9-472f9f83e698'::uuid AND tenant_id = v_tenant_id;
  -- [Refrigerantes] REFRIGERANTE LATA (350ML)
  UPDATE public.products
  SET price = 6.50::numeric
  WHERE id = '2593b3f7-9ef2-4975-1c8f-c3461a7a27c2'::uuid AND tenant_id = v_tenant_id;
  -- [Refrigerantes] REFRIGERANTES KS (290ML)
  UPDATE public.products
  SET price = 4.80::numeric
  WHERE id = 'c33d2db9-6a96-a959-e30a-2e1f5d6bbd08'::uuid AND tenant_id = v_tenant_id;
  -- [Refrigerantes] CAJUÍNA (500ML)
  UPDATE public.products
  SET name = 'CAJUÍNA (500ML)'
  WHERE id = 'e13e4a01-ab4a-b690-078c-8317fe4bedc6'::uuid AND tenant_id = v_tenant_id;
  -- [Sucos Grupo 1] SUCO DE TAMARINDO - Jarra 1L
  UPDATE public.products
  SET price = 16.50::numeric
  WHERE id = '76544dd1-43bf-a7f0-55e9-0dc923d4c914'::uuid AND tenant_id = v_tenant_id;
  -- [Sucos Grupo 1] SUCO DE LARANJA - 300ml
  UPDATE public.products
  SET category_id = v_cat_sucos_g1
  WHERE id = 'd320176f-f034-7bd9-2258-2156d8b52536'::uuid AND tenant_id = v_tenant_id;
  -- [Sucos Grupo 1] SUCO DE LARANJA - Jarra 1L
  UPDATE public.products
  SET category_id = v_cat_sucos_g1
  WHERE id = '470de54f-a882-712c-f5ed-0f16f47fcda9'::uuid AND tenant_id = v_tenant_id;
  -- [Sucos Grupo 2] SUCO DE CAJÁ - 300ml
  UPDATE public.products
  SET price = 8.00::numeric
  WHERE id = '9d877b9a-6a8c-d985-243d-9e3000682bf3'::uuid AND tenant_id = v_tenant_id;
  -- [Sucos Grupo 2] SUCO DE CAJÁ - Jarra 1L
  UPDATE public.products
  SET price = 20.00::numeric
  WHERE id = 'c276494d-ab8e-b5cb-b9e8-b5808f5faf8c'::uuid AND tenant_id = v_tenant_id;
  -- [Sucos Grupo 2] SUCO DE CAJU - 300ml
  UPDATE public.products
  SET price = 8.00::numeric
  WHERE id = '29048b59-e054-9333-1904-9caa3fd7b046'::uuid AND tenant_id = v_tenant_id;
  -- [Sucos Grupo 2] SUCO DE CAJU - Jarra 1L
  UPDATE public.products
  SET price = 20.00::numeric
  WHERE id = 'b51726e6-0758-88da-ef9a-edb94d18792f'::uuid AND tenant_id = v_tenant_id;
  -- [Cervejas] SPATEN (600ML)
  UPDATE public.products
  SET name = 'SPATEN (600ML)'
  WHERE id = 'b600d057-504c-85c9-4911-e78e6d9fdd55'::uuid AND tenant_id = v_tenant_id;
  -- [Doses] RED LABEL
  UPDATE public.products
  SET price = 15.00::numeric
  WHERE id = 'fba084a2-0999-0c3a-7527-8d729466e3ec'::uuid AND tenant_id = v_tenant_id;

  -- 3) Inserir apenas os 54 produtos faltantes
  FOR r IN
    SELECT * FROM (VALUES
      -- Carnes e Frango
      ('Carnes e Frango', 'FILÉ AO MOLHO MADEIRA (400G)', 'Arroz à grega, salada e farofa.', '400g', 120.00::numeric),
      ('Carnes e Frango', 'MEDALHÃO DE FILÉ C/ BACON AO MOLHO (400G)', 'Arroz à grega, salada, purê e farofa.', '400g', 125.00::numeric),
      ('Carnes e Frango', 'FILÉ NA CHAPA COM LEGUMES - 1/2 Porção (200g)', 'Arroz, purê e farofa.', '200g', 50.00::numeric),
      ('Carnes e Frango', 'FILÉ NA CHAPA COM LEGUMES - Inteira (400g)', 'Arroz, purê e farofa.', '400g', 100.00::numeric),
      ('Carnes e Frango', 'FILÉ À PARMEGIANA - 1/2 Porção (200g)', 'Empanado e frito coberto com molho de tomate, queijo, arroz e salada.', '200g', 60.00::numeric),
      ('Carnes e Frango', 'FILÉ À PARMEGIANA - Inteira (400g)', 'Empanado e frito coberto com molho de tomate, queijo, arroz e salada.', '400g', 120.00::numeric),
      ('Carnes e Frango', 'FRANGO NA CHAPA - 1/2 Porção (200g)', 'Frango na chapa com legumes, arroz, purê e salada.', '200g', 40.00::numeric),
      ('Carnes e Frango', 'FRANGO NA CHAPA - Inteira (400g)', 'Frango na chapa com legumes, arroz, purê e salada.', '400g', 80.00::numeric),

      -- Peixes e Mariscos
      ('Peixes e Mariscos', 'TORTA DE CAMARÃO - 1/2 Porção (200g)', 'Arroz, salada, purê e farofa.', '200g', 60.00::numeric),
      ('Peixes e Mariscos', 'TORTA DE CAMARÃO - Inteira (400g)', 'Arroz, salada, purê e farofa.', '400g', 115.00::numeric),
      ('Peixes e Mariscos', 'TORTA DE CARANGUEJO - 1/2 Porção (200g)', 'Arroz, salada, purê e farofa.', '200g', 60.00::numeric),
      ('Peixes e Mariscos', 'TORTA DE CARANGUEJO - Inteira (400g)', 'Arroz, salada, purê e farofa.', '400g', 115.00::numeric),
      ('Peixes e Mariscos', 'PEIXE À BRASILEIRA (400G)', 'Arroz, purê e farofa.', '400g', 139.00::numeric),
      ('Peixes e Mariscos', 'PEIXE À DELÍCIA (400G)', 'Arroz, purê e farofa.', '400g', 134.00::numeric),
      ('Peixes e Mariscos', 'RISOTO DE CAMARÃO (400G)', 'Salada, purê e farofa.', '400g', 104.00::numeric),
      ('Peixes e Mariscos', 'PEIXE À ESCABECHE (400G)', 'Peixe ao estilo escabeche.', '400g', 99.00::numeric),
      ('Peixes e Mariscos', 'PEIXE ENSOPADO C/ CAMARÃO (400G)', 'Acompanha arroz, purê de batata e farofa na manteiga.', '400g', 99.00::numeric),
      ('Peixes e Mariscos', 'PEIXE NA CHAPA C/ CAMARÃO E ALCAPARRAS (400G)', 'Arroz, purê e farofa.', '400g', 114.00::numeric),

      -- Porções Extras
      ('Porções Extras', 'ARROZ À GREGA', NULL, 'porção', 13.00::numeric),
      ('Porções Extras', 'SALADA TROPICAL', NULL, 'porção', 22.00::numeric),
      ('Porções Extras', 'SALADA ESPECIAL', NULL, 'porção', 25.00::numeric),

      -- Tira Gosto
      ('Tira Gosto', 'FILÉ (350G) COM FRITAS (400G)', NULL, 'porção', 75.00::numeric),
      ('Tira Gosto', 'BOLINHO DE MACAXEIRA C/ CARNE DE SOL (12 UNI)', NULL, '12 un', 33.00::numeric),
      ('Tira Gosto', 'ESPETINHO DE CAMARÃO', NULL, 'un', 20.00::numeric),
      ('Tira Gosto', 'BOLINHO DE QUEIJO (12 UNI)', NULL, '12 un', 32.00::numeric),
      ('Tira Gosto', 'CASQUINHA DE CARANGUEJO (125G)', NULL, '125g', 26.00::numeric),
      ('Tira Gosto', 'VATAPÁ (200G)', NULL, '200g', 18.00::numeric),
      ('Tira Gosto', 'CAMARÃO AO ALHO E ÓLEO (400G)', NULL, '400g', 66.00::numeric),
      ('Tira Gosto', 'CAMARÃO À MILANESA (350G)', NULL, '350g', 72.00::numeric),
      ('Tira Gosto', 'PATINHA DE CARANGUEJO (12 UNI)', NULL, '12 un', 26.00::numeric),
      ('Tira Gosto', 'BOLINHO DE PEIXE (12 UNI)', NULL, '12 un', 38.00::numeric),
      ('Tira Gosto', 'TENTAÇÃO DE CAMARÃO (200G)', NULL, '200g', 33.00::numeric),
      ('Tira Gosto', 'MACAXEIRA FRITA (400G)', NULL, '400g', 28.00::numeric),
      ('Tira Gosto', 'CARNE DE SOL (350G) C/ MACAXEIRA FRITA OU COZIDA (400G)', NULL, 'porção', 75.00::numeric),

      -- Refrigerantes
      ('Refrigerantes', 'COCA-COLA ZERO LATA', NULL, '350ml', 6.50::numeric),
      ('Refrigerantes', 'GUARANÁ ZERO LATA', NULL, '350ml', 6.50::numeric),

      -- Sucos Grupo 1
      ('Sucos Grupo 1', 'SUCO DE LIMÃO - 300ml', NULL, '300ml', 7.00::numeric),
      ('Sucos Grupo 1', 'SUCO DE LIMÃO - Jarra 1L', NULL, 'jarra 1L', 18.00::numeric),

      -- Coquetéis
      ('Coquetéis', 'COQUETEL DE UVA', NULL, 'taça', 14.00::numeric),
      ('Coquetéis', 'COQUETEL DE FRUTAS', NULL, 'taça', 14.00::numeric),
      ('Coquetéis', 'COQUETEL DE MARACUJÁ', NULL, 'taça', 14.00::numeric),
      ('Coquetéis', 'ALEXANDER', 'Creme de leite, leite condensado e licor de chocolate.', 'taça', 20.00::numeric),
      ('Coquetéis', 'BEIJO TROPICAL', 'Vodka, leite de coco e abacaxi.', 'taça', 16.00::numeric),
      ('Coquetéis', 'CAIPIROSKA', NULL, 'copo', 13.00::numeric),
      ('Coquetéis', 'CAIPIRINHA', NULL, 'copo', 10.00::numeric),
      ('Coquetéis', 'CAIPIFRUTAS DE KIWI', NULL, 'copo', 20.00::numeric),
      ('Coquetéis', 'CAIPIFRUTAS DE MORANGO', NULL, 'copo', 19.00::numeric),

      -- Cervejas
      ('Cervejas', 'RED BULL', NULL, 'lata', 15.00::numeric),

      -- Doses
      ('Doses', 'MARTINI', NULL, 'dose', 9.00::numeric),
      ('Doses', 'VODKA ABSOLUT', NULL, 'dose', 14.00::numeric),
      ('Doses', 'VODKA SMIRNOFF', NULL, 'dose', 9.00::numeric),
      ('Doses', 'BLACK LABEL', NULL, 'dose', 19.00::numeric),
      ('Doses', 'GIM', NULL, 'dose', 9.00::numeric),
      ('Doses', 'LIRA', NULL, 'dose', 10.00::numeric)
    ) AS p(cat_name, prod_name, prod_desc, prod_unit, prod_price)
  LOOP
    SELECT id INTO v_cat_id
    FROM public.categories
    WHERE tenant_id = v_tenant_id
      AND LOWER(TRIM(name)) = LOWER(TRIM(r.cat_name))
    LIMIT 1;

    IF NOT EXISTS (
      SELECT 1 FROM public.products
      WHERE tenant_id = v_tenant_id
        AND category_id = v_cat_id
        AND LOWER(TRIM(name)) = LOWER(TRIM(r.prod_name))
    ) THEN
      INSERT INTO public.products (
        tenant_id,
        category_id,
        name,
        description,
        price,
        type,
        unit,
        stock,
        control_stock
      ) VALUES (
        v_tenant_id,
        v_cat_id,
        r.prod_name,
        r.prod_desc,
        r.prod_price,
        'unit',
        r.prod_unit,
        0,
        false
      );
    END IF;
  END LOOP;

  RAISE NOTICE 'Sincronização diferencial /pizzaria-oasis concluída (4 novas categorias, 25 atualizações, 54 novos produtos).';
END $$;
