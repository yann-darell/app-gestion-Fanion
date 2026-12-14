-- ============================================================
-- Migration 033 : Correction du code de la compétence VALEURS SOCIALES
-- 6A2 -> 3A, et ajout du critère Pratique s'il est absent en base
-- ============================================================

DO $$
DECLARE
    v_dom_id UUID;
    v_pratique_id UUID;
    v_level TEXT;
    v_levels TEXT[] := ARRAY['SIL', 'CP', 'CE1', 'CE2', 'CM1', 'CM2'];
BEGIN
    -- 1. Renommer 6A2 -> 3A (et harmoniser l'intitulé VALEURS SOCIALES)
    UPDATE public.primary_domains
    SET code = '3A',
        name = 'VALEURS SOCIALES'
    WHERE upper(trim(code)) = '6A2'
       OR upper(trim(name)) LIKE '%VALEURS SOCIALES%';

    -- 2. Vérifier la présence d'un critère Pratique sur 3A sans créer de doublon
    SELECT id INTO v_dom_id
    FROM public.primary_domains
    WHERE upper(trim(code)) = '3A'
    ORDER BY order_index DESC
    LIMIT 1;

    IF v_dom_id IS NOT NULL THEN
        SELECT id INTO v_pratique_id
        FROM public.primary_sub_evaluations
        WHERE domain_id = v_dom_id
          AND lower(label) LIKE '%pratique%'
        LIMIT 1;

        IF v_pratique_id IS NULL THEN
            -- Décaler Savoir-être en position 4 s'il était en position 3
            UPDATE public.primary_sub_evaluations
            SET order_index = 4,
                label = '4: Savoir-être'
            WHERE domain_id = v_dom_id
              AND lower(label) LIKE '%savoir%'
              AND order_index = 3;

            INSERT INTO public.primary_sub_evaluations (domain_id, label, order_index)
            VALUES (v_dom_id, '3: Pratique', 3)
            RETURNING id INTO v_pratique_id;

            FOREACH v_level IN ARRAY v_levels LOOP
                INSERT INTO public.primary_scales (level, sub_evaluation_id, max_score)
                VALUES (v_level, v_pratique_id, 8)
                ON CONFLICT DO NOTHING;
            END LOOP;
        END IF;
    END IF;
END $$;
