-- ============================================================
-- Migration 032 : Suppression du doublon « Pratique » sur la
-- dernière compétence du primaire (et toute compétence en doublon)
-- ============================================================
-- Certaines bases contiennent deux sous-évaluations « Pratique »
-- sur la dernière compétence (6A2 - VALEURS SOCIALES), ce qui fausse
-- le barème total et les moyennes finales.
-- Cette migration conserve la 1ère occurrence (plus petit order_index)
-- et supprime la 2ème occurrence après bascule éventuelle des notes
-- sans conflit.
-- ============================================================

DO $$
DECLARE
    rec RECORD;
BEGIN
    FOR rec IN
        WITH ranked_pratique AS (
            SELECT
                se.id,
                se.domain_id,
                se.label,
                se.order_index,
                FIRST_VALUE(se.id) OVER (
                    PARTITION BY se.domain_id
                    ORDER BY se.order_index ASC, se.id ASC
                ) AS keep_id,
                ROW_NUMBER() OVER (
                    PARTITION BY se.domain_id
                    ORDER BY se.order_index ASC, se.id ASC
                ) AS rn
            FROM public.primary_sub_evaluations se
            WHERE lower(se.label) LIKE '%pratique%'
        )
        SELECT id AS dup_id, keep_id
        FROM ranked_pratique
        WHERE rn > 1
    LOOP
        -- Copier les notes vers la 1ère sous-évaluation si celle-ci n'a pas déjà une note
        INSERT INTO public.primary_grades (student_id, sub_evaluation_id, primary_evaluation_id, score)
        SELECT pg.student_id, rec.keep_id, pg.primary_evaluation_id, pg.score
        FROM public.primary_grades pg
        WHERE pg.sub_evaluation_id = rec.dup_id
        ON CONFLICT (student_id, sub_evaluation_id, primary_evaluation_id) DO NOTHING;

        -- Supprimer la 2ème sous-évaluation (cascade sur primary_scales et primary_grades restants)
        DELETE FROM public.primary_sub_evaluations WHERE id = rec.dup_id;
    END LOOP;
END $$;
