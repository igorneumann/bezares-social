<?php
/**
 * «Siguiendo»: publicaciones recientes de las cuentas que se eligen a mano (ninguna red da por API la lista de las que sigue la página).
 *  - Instagram: cuentas profesionales, por su @usuario (Business Discovery; basta con los permisos que ya usa el panel).
 *  - Facebook: páginas públicas; Meta exige aprobar «Page Public Content Access» en la revisión de la app.
 *  - LinkedIn: no deja leer publicaciones de empresas que no administras; solo se guarda el enlace a su página.
 */
class Following
{
    const EVERY = 7200;      // revisión automática cada 2 horas
    const KEEP_DAYS = 30;    // las publicaciones de otros solo se guardan 30 días
    const MAX_ACCOUNTS = 60;
    const PER_ACCOUNT = 12;  // publicaciones que se piden de cada cuenta
    const NETS = array('instagram' => 'Instagram', 'facebook' => 'Facebook', 'linkedin' => 'LinkedIn');

    /** Usuario o enlace pegado → identificador de la cuenta en esa red. */
    public static function parse($net, $input)
    {
        $s = trim((string) $input);
        $s = preg_replace('#^https?://(www\.|m\.|es\.)?#i', '', $s);
        if ($net === 'instagram') {
            $s = preg_replace('#^instagram\.com/#i', '', $s);
            $s = ltrim(strtok($s, '/?#'), '@');
            if (!preg_match('/^[A-Za-z0-9._]{1,30}$/D', $s)) {
                throw new AppError('Escribe el @usuario de Instagram o el enlace a su perfil (instagram.com/usuario).');
            }
            return strtolower($s);
        }
        if ($net === 'facebook') {
            if (preg_match('#^facebook\.com/profile\.php\?id=(\d{5,25})#i', $s, $m)) {
                return $m[1];
            }
            $s = preg_replace('#^(facebook|fb)\.com/(pg/)?#i', '', $s);
            $s = ltrim(strtok($s, '/?#'), '@');
            if (!preg_match('/^[A-Za-z0-9.\-]{2,100}$/D', $s)) {
                throw new AppError('Escribe el nombre de usuario de la página de Facebook o el enlace a ella (facebook.com/pagina).');
            }
            return $s;
        }
        if ($net === 'linkedin') {
            if (!preg_match('#^linkedin\.com/(company|showcase|school)/([A-Za-z0-9\-_%.]{1,100})#i', $s, $m) && !preg_match('#^()([A-Za-z0-9\-_.]{2,100})$#D', $s, $m)) {
                throw new AppError('Pega el enlace a la página de empresa de LinkedIn (linkedin.com/company/empresa).');
            }
            return ($m[1] !== '' ? strtolower($m[1]) : 'company') . '/' . $m[2];
        }
        throw new AppError('Red no válida.');
    }

    /** Enlace a la cuenta en su red. */
    public static function profile_url(array $f)
    {
        switch ($f['network']) {
            case 'instagram':
                return 'https://www.instagram.com/' . rawurlencode($f['handle']) . '/';
            case 'facebook':
                return 'https://www.facebook.com/' . rawurlencode($f['handle']);
            case 'linkedin':
                list($kind, $slug) = explode('/', $f['handle'], 2);
                return 'https://www.linkedin.com/' . rawurlencode($kind) . '/' . str_replace('%25', '%', rawurlencode($slug)) . '/';
        }
        return '';
    }

    public static function add($net, $input)
    {
        if (!isset(self::NETS[$net])) {
            throw new AppError('Elige la red de la cuenta.');
        }
        $handle = self::parse($net, $input);
        if ((int) DB::val('SELECT COUNT(*) FROM follows') >= self::MAX_ACCOUNTS) {
            throw new AppError('Ya hay ' . self::MAX_ACCOUNTS . ' cuentas en la lista: quita alguna antes de añadir otra.');
        }
        if (DB::val('SELECT id FROM follows WHERE network = ? AND handle = ?', array($net, $handle))) {
            throw new AppError('Esa cuenta ya está en la lista.');
        }
        $name = $net === 'linkedin' ? ucwords(str_replace(array('-', '_'), ' ', rawurldecode(explode('/', $handle, 2)[1]))) : ($net === 'instagram' ? '@' . $handle : $handle);
        $id = DB::insert('follows', array('network' => $net, 'handle' => $handle, 'name' => mb_substr($name, 0, 190), 'created_at' => time()));
        if ($net !== 'linkedin') {
            self::refresh_one(DB::row('SELECT * FROM follows WHERE id = ?', array($id)));
        }
        return $id;
    }

    public static function remove($id)
    {
        DB::exec('DELETE FROM follow_posts WHERE follow_id = ?', array((int) $id));
        DB::exec('DELETE FROM follows WHERE id = ?', array((int) $id));
    }

    /** Cuentas con el número de publicaciones guardadas. */
    public static function accounts()
    {
        return DB::rows("SELECT f.*, (SELECT COUNT(*) FROM follow_posts p WHERE p.follow_id = f.id) AS n FROM follows f ORDER BY FIELD(f.network, 'instagram', 'facebook', 'linkedin'), f.name");
    }

    /** @return array{rows:array, total:int} */
    public static function listing($followId, $page, $per)
    {
        $where = $followId ? 'p.follow_id = ?' : '1 = 1';
        $args = $followId ? array((int) $followId) : array();
        return array(
            'total' => (int) DB::val('SELECT COUNT(*) FROM follow_posts p WHERE ' . $where, $args),
            'rows'  => DB::rows('SELECT p.*, f.network, f.name, f.handle FROM follow_posts p JOIN follows f ON f.id = p.follow_id WHERE ' . $where
                . ' ORDER BY p.created_at DESC, p.id DESC LIMIT ' . (int) $per . ' OFFSET ' . (int) (($page - 1) * $per), $args),
        );
    }

    /* ---------------------------------------------------------------- lectura */

    /** Revisión del cron. */
    public static function run_due()
    {
        if ((int) kv_get('following_last') < time() - self::EVERY) {
            self::refresh_all();
        }
    }

    /** Botón «Buscar publicaciones nuevas». @return int publicaciones nuevas */
    public static function refresh_manual()
    {
        if ((int) kv_get('following_manual') > time() - 60) {
            throw new AppError('Espera un minuto antes de volver a buscar.');
        }
        kv_set('following_manual', time());
        return self::refresh_all();
    }

    private static function refresh_all()
    {
        kv_set('following_last', time());
        @set_time_limit(300);
        DB::exec('DELETE FROM follow_posts WHERE created_at < ?', array(time() - self::KEEP_DAYS * 86400));
        $n = 0;
        foreach (DB::rows("SELECT * FROM follows WHERE network <> 'linkedin' ORDER BY fetched_at") as $f) {
            $n += self::refresh_one($f);
        }
        return $n;
    }

    /** Lee una cuenta y guarda sus publicaciones. Los errores quedan en la cuenta. @return int publicaciones nuevas */
    private static function refresh_one(array $f)
    {
        $n = 0;
        $error = '';
        try {
            if (!Settings::configured($f['network'])) {
                throw new AppError('Falta configurar ' . self::NETS[$f['network']] . ' (Configuración).');
            }
            $data = $f['network'] === 'instagram' ? self::read_instagram($f['handle']) : self::read_facebook($f['handle']);
            $min = time() - self::KEEP_DAYS * 86400;
            foreach ($data['posts'] as $p) {
                if ($p['id'] === '' || $p['t'] < $min) {
                    continue;
                }
                $st = DB::exec('INSERT INTO follow_posts (follow_id, ext_id, body, image, url, created_at, likes, comments, fetched_at) VALUES (?,?,?,?,?,?,?,?,?)
                    ON DUPLICATE KEY UPDATE body = VALUES(body), image = VALUES(image), url = VALUES(url), likes = VALUES(likes), comments = VALUES(comments), fetched_at = VALUES(fetched_at)',
                    array((int) $f['id'], mb_substr($p['id'], 0, 80), mb_substr($p['text'], 0, 5000), mb_substr(safe_url($p['image']), 0, 1000), mb_substr(safe_url($p['url']), 0, 1000),
                        $p['t'], $p['likes'], $p['comments'], time()));
                $n += $st->rowCount() === 1 ? 1 : 0;
            }
            if ($data['name'] !== '') {
                DB::update('follows', array('name' => mb_substr($data['name'], 0, 190)), array('id' => (int) $f['id']));
            }
        } catch (AppError $e) {
            $error = $e->getMessage();
            log_error('Siguiendo ' . $f['network'] . ' ' . $f['handle'] . ': ' . $error);
        }
        DB::update('follows', array('fetched_at' => time(), 'error' => mb_substr($error, 0, 400)), array('id' => (int) $f['id']));
        return $n;
    }

    private static function ig_token()
    {
        return Settings::get('ig_token') !== '' ? Settings::get('ig_token') : Settings::get('fb_page_token');
    }

    /** Campos de Business Discovery para una cuenta (el usuario ya viene validado por parse()). */
    public static function ig_fields($username, $limit)
    {
        return 'business_discovery.username(' . $username . '){username,name,media.limit(' . (int) $limit . '){id,caption,permalink,timestamp,media_type,media_url,thumbnail_url,like_count,comments_count}}';
    }

    /** Publicaciones recientes de una cuenta profesional de Instagram. */
    private static function read_instagram($username)
    {
        $r = MetaGraph::call('GET', Settings::get('ig_user_id'), array('fields' => self::ig_fields($username, self::PER_ACCOUNT)), self::ig_token(), 30);
        if ($r['status'] !== 200 || !isset($r['json']['business_discovery'])) {
            $code = isset($r['json']['error']['code']) ? (int) $r['json']['error']['code'] : 0;
            throw new AppError(in_array($code, array(100, 110), true)
                ? 'Instagram no encuentra la cuenta o no es profesional (empresa o creador): solo se pueden leer esas.'
                : 'Instagram: ' . Http::err($r));
        }
        $d = $r['json']['business_discovery'];
        $posts = array();
        foreach (isset($d['media']['data']) && is_array($d['media']['data']) ? $d['media']['data'] : array() as $m) {
            $posts[] = array(
                'id'       => isset($m['id']) ? (string) $m['id'] : '',
                'text'     => isset($m['caption']) ? (string) $m['caption'] : '',
                'image'    => isset($m['media_type']) && $m['media_type'] === 'VIDEO' ? (isset($m['thumbnail_url']) ? (string) $m['thumbnail_url'] : '') : (isset($m['media_url']) ? (string) $m['media_url'] : ''),
                'url'      => isset($m['permalink']) ? (string) $m['permalink'] : '',
                't'        => isset($m['timestamp']) ? (int) strtotime($m['timestamp']) : 0,
                'likes'    => isset($m['like_count']) ? (int) $m['like_count'] : null,
                'comments' => isset($m['comments_count']) ? (int) $m['comments_count'] : null,
            );
        }
        $name = isset($d['name']) && $d['name'] !== '' ? (string) $d['name'] : (isset($d['username']) ? '@' . $d['username'] : '');
        return array('name' => $name, 'posts' => $posts);
    }

    /** Publicaciones recientes de una página pública de Facebook. */
    private static function read_facebook($page)
    {
        $r = MetaGraph::call('GET', rawurlencode($page), array('fields' => 'name,posts.limit(' . self::PER_ACCOUNT . '){id,message,created_time,permalink_url,full_picture}'), Settings::get('fb_page_token'), 30);
        if ($r['status'] !== 200) {
            $code = isset($r['json']['error']['code']) ? (int) $r['json']['error']['code'] : 0;
            throw new AppError($code === 10 || ($code >= 200 && $code < 300)
                ? 'Meta no permite leer páginas que no administras sin «Page Public Content Access» (revisión de la app). ' . Http::err($r)
                : ($code === 100 || $code === 803 ? 'Facebook no encuentra esa página o no es pública.' : 'Facebook: ' . Http::err($r)));
        }
        $posts = array();
        foreach (isset($r['json']['posts']['data']) && is_array($r['json']['posts']['data']) ? $r['json']['posts']['data'] : array() as $p) {
            $posts[] = array(
                'id'       => isset($p['id']) ? (string) $p['id'] : '',
                'text'     => isset($p['message']) ? (string) $p['message'] : '',
                'image'    => isset($p['full_picture']) ? (string) $p['full_picture'] : '',
                'url'      => isset($p['permalink_url']) ? (string) $p['permalink_url'] : '',
                't'        => isset($p['created_time']) ? (int) strtotime($p['created_time']) : 0,
                'likes'    => null,
                'comments' => null,
            );
        }
        return array('name' => isset($r['json']['name']) ? (string) $r['json']['name'] : '', 'posts' => $posts);
    }
}
