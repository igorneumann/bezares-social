<?php
/**
 * Publicaciones hechas fuera del panel: se leen de cada red y se guardan como publicaciones «external»,
 * para verlas en Publicaciones con sus estadísticas y respuestas. La misma publicación en varias redes
 * (mismo texto, pocos días de diferencia) se agrupa en una sola, también con las hechas desde el panel.
 */
class PageSync
{
    const EVERY = 10800;      // cada 3 horas
    const PER_NETWORK = 25;   // últimas publicaciones que se piden de cada red
    const RECENT = 900;       // lo de los últimos 15 minutos espera: puede estar publicándolo el propio panel
    const GROUP_DAYS = 3;     // diferencia máxima para considerar que es la misma publicación

    /** Revisión del cron. */
    public static function run_due()
    {
        if ((int) kv_get('pagesync_last') < time() - self::EVERY) {
            self::refresh();
        }
    }

    /** Botón «Traer las publicaciones de las redes». @return int publicaciones nuevas */
    public static function refresh_manual()
    {
        if ((int) kv_get('pagesync_manual') > time() - 60) {
            throw new AppError('Espera un minuto antes de volver a buscar.');
        }
        kv_set('pagesync_manual', time());
        return self::refresh();
    }

    /** @return int publicaciones nuevas (contando una vez las agrupadas) */
    public static function refresh()
    {
        kv_set('pagesync_last', time());
        @set_time_limit(300);
        $months = Publisher::retention_months();
        $min = $months > 0 ? strtotime('-' . $months . ' months') : 0;
        $items = array();
        foreach (array_keys(Social::NETWORKS) as $net) {
            if (!Settings::configured($net)) {
                continue;
            }
            try {
                foreach (Social::handler($net)->own_posts(self::PER_NETWORK) as $p) {
                    if ($p['id'] !== '' && $p['t'] > $min && $p['t'] < time() - self::RECENT) {
                        $p['net'] = $net;
                        $items[] = $p;
                    }
                }
                kv_set('pagesync_error:' . $net, '');
            } catch (AppError $e) {
                kv_set('pagesync_error:' . $net, mb_substr($e->getMessage(), 0, 300));
                log_error('Publicaciones de ' . $net . ': ' . $e->getMessage());
            }
        }
        // De la más antigua a la más reciente: así la primera red crea la publicación y las demás se le unen.
        usort($items, function ($a, $b) {
            return $a['t'] - $b['t'];
        });
        $n = 0;
        foreach ($items as $p) {
            $n += self::import($p);
        }
        // Las recién traídas (y las que aún no tengan) reciben sus estadísticas ya, sin esperar a la actualización del cron.
        try {
            Publisher::refresh_metrics(0, 150, true);
        } catch (Exception $e) {
            log_error('Estadísticas de las publicaciones traídas: ' . $e->getMessage());
        }
        return $n;
    }

    /** Guarda una publicación de una red si no está ya. @return int 1 si crea una publicación nueva */
    private static function import(array $p)
    {
        if (DB::val('SELECT id FROM posts WHERE network = ? AND ext_id = ? LIMIT 1', array($p['net'], $p['id']))) {
            return 0;
        }
        $pubId = self::same_publication($p);
        $created = 0;
        if (!$pubId) {
            $text = trim($p['text']);
            $first = trim((string) strtok($text, "\n"));
            $pubId = DB::insert('publications', array(
                'user_id' => 0, 'status' => 'external', 'title' => mb_substr($first !== '' ? $first : Social::label($p['net']), 0, 120),
                'image_url' => mb_substr(safe_url($p['image']), 0, 1000), 'post_text' => $text, 'tweet_text' => '',
                'networks' => $p['net'], 'add_link' => 0, 'created_at' => $p['t'],
            ));
            $created = 1;
        } else {
            $pub = DB::row('SELECT networks, image_url FROM publications WHERE id = ?', array($pubId));
            $nets = array_filter(explode(',', (string) $pub['networks']));
            if (!in_array($p['net'], $nets, true)) {
                $nets[] = $p['net'];
            }
            $upd = array('networks' => implode(',', $nets));
            if ($pub['image_url'] === '' && safe_url($p['image']) !== '') {
                $upd['image_url'] = mb_substr(safe_url($p['image']), 0, 1000);
            }
            DB::update('publications', $upd, array('id' => $pubId));
        }
        DB::insert('posts', array('publication_id' => $pubId, 'network' => $p['net'], 'status' => 'ok', 'ext_id' => mb_substr($p['id'], 0, 190),
            'url' => mb_substr(safe_url($p['url']), 0, 1000), 'created_at' => $p['t']));
        return $created;
    }

    /** Publicación (del panel o ya importada) con el mismo texto, de pocos días antes o después y sin esa red. */
    private static function same_publication(array $p)
    {
        $key = self::key($p['text']);
        if (mb_strlen($key) < 20) {
            return 0; // sin texto suficiente (solo foto, o una línea) no se puede saber si es la misma
        }
        $range = self::GROUP_DAYS * 86400;
        $rows = DB::rows("SELECT p.id, p.post_text, p.tweet_text, p.texts FROM publications p WHERE p.status IN ('published', 'external') AND p.created_at BETWEEN ? AND ?
            AND NOT EXISTS (SELECT 1 FROM posts o WHERE o.publication_id = p.id AND o.network = ?) ORDER BY ABS(p.created_at - ?) LIMIT 50",
            array($p['t'] - $range, $p['t'] + $range, $p['net'], $p['t']));
        foreach ($rows as $r) {
            $texts = array($r['post_text'], $r['tweet_text']);
            foreach ((array) json_decode((string) $r['texts'], true) as $t) {
                $texts[] = (string) $t;
            }
            foreach ($texts as $t) {
                if (self::similar($key, self::key($t))) {
                    return (int) $r['id'];
                }
            }
        }
        return 0;
    }

    /** Texto reducido para comparar: sin enlaces, hashtags, menciones, emojis ni puntuación. */
    public static function key($text)
    {
        $t = mb_strtolower((string) $text);
        $t = preg_replace('#https?://\S+#u', ' ', $t);
        $t = preg_replace('/[#@][\p{L}\p{N}_]+/u', ' ', $t);
        $t = preg_replace('/[^\p{L}\p{N}]+/u', ' ', $t);
        return trim(preg_replace('/\s+/u', ' ', $t));
    }

    /** ¿Empieza igual? El principio del más corto debe aparecer en el otro (sirve para posts bilingües y textos recortados por red). */
    public static function similar($a, $b)
    {
        if ($a === '' || $b === '') {
            return false;
        }
        if (mb_strlen($a) > mb_strlen($b)) {
            list($a, $b) = array($b, $a);
        }
        if (mb_strlen($a) < 20) {
            return false;
        }
        return mb_strpos($b, mb_substr($a, 0, 50)) !== false;
    }
}
