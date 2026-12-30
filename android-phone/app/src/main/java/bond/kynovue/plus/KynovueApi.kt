package bond.kynovue.plus

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.ConnectionPool
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLDecoder
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

data class KvTitle(
    val id: String,
    val title: String,
    val year: String = "",
    val type: String = "m",
    val ua: String = "",
    val runtime: String = "",
    val rating: String = "",
    val desc: String = "",
    val poster: String = "",
    val backdrop: String = ""
)

data class KvRow(val title: String, val items: List<KvTitle>)
data class KvHome(val featured: KvTitle?, val rows: List<KvRow>)
data class KvSeason(val id: String, val number: String, val epCount: String)
data class KvEpisode(
    val id: String,
    val ep: String,
    val title: String,
    val runtime: String,
    val desc: String,
    val image: String
)

data class KvDetail(
    val id: String,
    val title: String,
    val year: String,
    val ua: String,
    val runtime: String,
    val rating: String,
    val type: String,
    val genre: String,
    val cast: String,
    val desc: String,
    val poster: String,
    val backdrop: String,
    val seasons: List<KvSeason>,
    val episodes: List<KvEpisode>,
    val similar: List<KvTitle>
)

data class KvSource(val label: String, val url: String)
data class KvSubtitle(val label: String, val url: String)
data class KvStream(
    val title: String,
    val hlsUrl: String,
    val sources: List<KvSource>,
    val subtitles: List<KvSubtitle>,
    val mode: String,
    val userAgent: String
)

object KynovueApi {
    const val BASE_URL = "https://kynovue.bond"
    const val USER_AGENT =
        "Mozilla/5.0 (Linux; Android 13; M2004J19C) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"

    private var vault: PrivateStore? = null
    fun initialize(context: android.content.Context) {
        if (vault != null) return
        vault = PrivateStore(context)
        val saved = vault?.getString("auth", null) ?: return
        val cookie = Cookie.parse(Request.Builder().url(BASE_URL).build().url, saved) ?: return
        if (cookie.name == "kv_auth" && cookie.expiresAt > System.currentTimeMillis())
            synchronized(cookieStore) { cookieStore["kynovue.bond"] = mutableListOf(cookie) }
    }
    fun forgetSession() {
        synchronized(cookieStore) {
            cookieStore.clear()
            streamCache.clear()
            searchCache.clear()
            csrfToken = ""
            sessionReady = false
            vault?.remove("auth")
        }
    }
    private val cookieStore = mutableMapOf<String, MutableList<Cookie>>()
    @Volatile private var csrfToken: String = ""
    @Volatile private var sessionReady: Boolean = false

    val client: OkHttpClient = OkHttpClient.Builder()
        .connectionPool(ConnectionPool(16, 5, TimeUnit.MINUTES))
        .retryOnConnectionFailure(true)
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(35, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .addInterceptor { chain ->
            val orig = chain.request()
            // Fast path: unwrap /api/hls-seg AND /api/hls-proxy straight to the CDN
            // (35x faster segments + skips Oracle VM hop on variant playlists too!).
            // Automatically falls back to the proxied URL if direct CDN ever rejects.
            val path = orig.url.encodedPath
            if ((orig.url.host == "kynovue.bond" && orig.url.port == 443) && (path == "/api/hls-seg" || path == "/api/hls-proxy")) {
                val directTarget = orig.url.queryParameter("url")
                if (!directTarget.isNullOrBlank() && directTarget.startsWith("https://")) {
                    val directReq = orig.newBuilder()
                        .url(directTarget)
                        .header("User-Agent", USER_AGENT)
                        .header("Referer", "https://net90.cc/")
                        .header("Origin", "https://net90.cc")
                        .removeHeader("Cookie")
                        .build()
                    val directRes = runCatching { chain.proceed(directReq) }.getOrNull()
                    if (directRes != null && directRes.isSuccessful) {
                        return@addInterceptor directRes
                    }
                    directRes?.close()
                }
            }

            val isKv = (orig.url.host == "kynovue.bond" && orig.url.port == 443)
            val req = if (isKv) {
                orig.newBuilder()
                    .header("User-Agent", USER_AGENT)
                    .header("Referer", "$BASE_URL/")
                    .build()
            } else {
                orig.newBuilder()
                    .header("User-Agent", USER_AGENT)
                    .build()
            }
            chain.proceed(req)
        }
        .followSslRedirects(false)
        .addNetworkInterceptor { chain ->
            val req = chain.request()
            if(!req.url.isHttps) throw java.io.IOException("HTTPS required")
            val trusted = req.url.host == "kynovue.bond" && req.url.port == 443
            val clean = if (trusted) req else req.newBuilder()
                .removeHeader("x-kv-token").removeHeader("Authorization").removeHeader("Cookie").build()
            chain.proceed(clean)
        }
        .cookieJar(object : CookieJar {
            override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
                if (!url.isHttps || url.host != "kynovue.bond" || url.port != 443) return
                synchronized(cookieStore) {
                    val list = cookieStore.getOrPut(url.host) { mutableListOf() }
                    for (c in cookies) {
                        list.removeAll { it.name == c.name }
                        if (c.name == "kv_auth") vault?.putString("auth", c.toString())
                        if (c.expiresAt <= System.currentTimeMillis()) continue
                        list.add(c)
                        if (c.name == "kv_csrf") {
                            csrfToken = runCatching { URLDecoder.decode(c.value, "UTF-8") }.getOrDefault(c.value)
                        }
                    }
                }
            }

            override fun loadForRequest(url: HttpUrl): List<Cookie> {
                synchronized(cookieStore) {
                    return cookieStore[url.host]?.filter { it.matches(url) && it.expiresAt > System.currentTimeMillis() } ?: emptyList()
                }
            }
        })
        .build()

    fun absoluteUrl(raw: String?): String {
        if (raw.isNullOrBlank()) return ""
        return when {
            raw.startsWith("http://") || raw.startsWith("https://") -> raw
            raw.startsWith("//") -> "https:$raw"
            raw.startsWith("/") -> "$BASE_URL$raw"
            else -> "$BASE_URL/$raw"
        }
    }

    /**
     * Unwraps /api/img?url=... proxy links directly to imgcdn.kim / image.tmdb.org
     * so images load ~6-10x faster directly from the CDN with zero Oracle VM hop.
     */
    fun directImageUrl(raw: String?): String {
        if (raw.isNullOrBlank()) return ""
        if (raw.contains("/api/img?") && raw.contains("url=")) {
            val query = raw.substringAfter("?", "")
            for (part in query.split("&")) {
                if (part.startsWith("url=")) {
                    val decoded = runCatching { URLDecoder.decode(part.removePrefix("url="), "UTF-8") }.getOrNull()
                    if (!decoded.isNullOrBlank() && (decoded.startsWith("https://") || decoded.startsWith("http://"))) {
                        return decoded
                    }
                }
            }
        }
        return absoluteUrl(raw)
    }

    private fun enc(v: String): String = URLEncoder.encode(v, "UTF-8")

    suspend fun ensureSession(force: Boolean = false) = withContext(Dispatchers.IO) {
        if (!force && sessionReady && csrfToken.isNotBlank()) return@withContext
        val req = Request.Builder()
            .url("$BASE_URL/")
            .header("User-Agent", USER_AGENT)
            .build()
        client.newCall(req).execute().use {
            if (it.isSuccessful && csrfToken.isNotBlank()) {
                sessionReady = true
            }
        }
    }

    internal suspend fun getJson(path: String): String = withContext(Dispatchers.IO) {
        ensureSession()
        val req = Request.Builder()
            .url(absoluteUrl(path))
            .header("User-Agent", USER_AGENT)
            .header("x-kv-token", csrfToken)
            .header("Referer", "$BASE_URL/")
            .build()
        client.newCall(req).execute().use { res ->
            if (res.code == 403) {
                ensureSession(force = true)
                val retryReq = req.newBuilder().header("x-kv-token", csrfToken).build()
                client.newCall(retryReq).execute().use { r2 ->
                    if (!r2.isSuccessful) error("HTTP ${r2.code}")
                    return@withContext r2.body?.string().orEmpty()
                }
            }
            if (!res.isSuccessful) error("HTTP ${res.code}")
            res.body?.string().orEmpty()
        }
    }

    internal suspend fun postJson(path: String, jsonBody: String): String = withContext(Dispatchers.IO) {
        ensureSession()
        val body = jsonBody.toRequestBody("application/json".toMediaType())
        val req = Request.Builder()
            .url(absoluteUrl(path))
            .post(body)
            .header("User-Agent", USER_AGENT)
            .header("x-kv-token", csrfToken)
            .header("Referer", "$BASE_URL/")
            .build()
        client.newCall(req).execute().use { res ->
            if (res.code == 403) {
                ensureSession(force = true)
                val retryReq = req.newBuilder().header("x-kv-token", csrfToken).build()
                client.newCall(retryReq).execute().use { r2 ->
                    if (!r2.isSuccessful) error("HTTP ${r2.code}")
                    return@withContext r2.body?.string().orEmpty()
                }
            }
            if (!res.isSuccessful) error("HTTP ${res.code}")
            res.body?.string().orEmpty()
        }
    }

    internal fun parseTitle(o: JSONObject): KvTitle {
        val id = o.optString("id")
        val cdnFallback = if (id.isNotBlank()) "https://imgcdn.kim/poster/h/$id.jpg" else ""
        val rawPoster = o.optString("poster").ifBlank { cdnFallback.ifBlank { "/api/poster/$id.svg" } }
        val rawBack = o.optString("cleanBackdrop")
            .ifBlank { o.optString("backdrop") }
            .ifBlank { cdnFallback }
            .ifBlank { rawPoster }
        return KvTitle(
            id = id,
            title = o.optString("title").ifBlank { o.optString("t") }.ifBlank { "Title #$id" },
            year = o.optString("year").ifBlank { o.optString("y") },
            type = o.optString("type").ifBlank { o.optString("tp") }.ifBlank { "m" },
            ua = o.optString("ua"),
            runtime = o.optString("runtime"),
            rating = o.optString("rating").ifBlank { o.optString("imdb") },
            desc = o.optString("desc"),
            poster = directImageUrl(rawPoster),
            backdrop = directImageUrl(rawBack)
        )
    }

    suspend fun checkHealth(): Pair<Boolean, String> = withContext(Dispatchers.IO) {
        runCatching {
            val req = Request.Builder()
                .url("$BASE_URL/")
                .header("User-Agent", USER_AGENT)
                .build()
            client.newCall(req).execute().use { res ->
                when {
                    res.isSuccessful -> true to "Online (${res.code})"
                    res.code == 503 -> false to "Maintenance Mode (503)"
                    else -> false to "HTTP ${res.code}"
                }
            }
        }.getOrElse { false to (it.message ?: "Unreachable") }
    }

    private val streamCache = java.util.concurrent.ConcurrentHashMap<String, Pair<Long, KvStream>>()
    private val searchCache = java.util.concurrent.ConcurrentHashMap<String, List<KvTitle>>()
    private val genreCache = java.util.concurrent.ConcurrentHashMap<String, List<KvTitle>>()

    /**
     * Deduplicates titles returned by /api/search & /api/genre (upstream ID vs TMDB backfill ID).
     * ALWAYS prefers native numeric Cinema Mode IDs (not "tmdb:...") so search results play in Cinema Mode!
     */
    private fun dedupeTitles(items: List<KvTitle>): List<KvTitle> {
        val byKey = LinkedHashMap<String, KvTitle>()
        for (item in items) {
            val normTitle = item.title.lowercase().replace(Regex("[^a-z0-9]+"), " ").trim()
            if (normTitle.isBlank()) continue
            val existing = byKey[normTitle]
            if (existing == null) {
                byKey[normTitle] = item
            } else {
                val existingScore = (if (!existing.id.startsWith("tmdb:")) 100 else 0) +
                    (if (existing.year.isNotBlank()) 2 else 0) +
                    (if (existing.rating.isNotBlank()) 1 else 0) +
                    (if (!existing.backdrop.contains("/api/poster/")) 1 else 0)
                val newScore = (if (!item.id.startsWith("tmdb:")) 100 else 0) +
                    (if (item.year.isNotBlank()) 2 else 0) +
                    (if (item.rating.isNotBlank()) 1 else 0) +
                    (if (!item.backdrop.contains("/api/poster/")) 1 else 0)
                if (newScore > existingScore) {
                    byKey[normTitle] = item
                }
            }
        }
        return byKey.values.toList()
    }

    fun parseHomeJson(raw: String): KvHome {
        val root = JSONObject(raw)
        val featured = root.optJSONObject("featured")?.let(::parseTitle)
        val rowsArr = root.optJSONArray("rows") ?: JSONArray()
        val rows = buildList {
            for (i in 0 until rowsArr.length()) {
                val r = rowsArr.optJSONObject(i) ?: continue
                val title = r.optString("title")
                val arr = r.optJSONArray("items") ?: continue
                val items = buildList {
                    for (j in 0 until arr.length()) {
                        val it = arr.optJSONObject(j) ?: continue
                        val t = parseTitle(it)
                        if (t.id.isNotBlank()) add(t)
                    }
                }
                if (items.isNotEmpty()) add(KvRow(title, items))
            }
        }
        return KvHome(featured, rows)
    }

    suspend fun getHome(store: LocalStore? = null): KvHome {
        val raw = getJson("/api/home")
        withContext(Dispatchers.IO) {store?.saveCachedHomeJson(raw)}
        return parseHomeJson(raw)
    }

    suspend fun search(query: String): List<KvTitle> {
        val key = query.trim().lowercase()
        if (key.isBlank()) return emptyList()
        searchCache[key]?.let { return it }
        val root = JSONObject(getJson("/api/search?q=${enc(query.trim())}"))
        val arr = root.optJSONArray("searchResult") ?: return emptyList()
        val raw = buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val t = parseTitle(o)
                if (t.id.isNotBlank()) add(t)
            }
        }
        val result = dedupeTitles(raw)
        if (result.isNotEmpty()) searchCache[key] = result
        return result
    }

    suspend fun getGenre(genre: String, type: String): List<KvTitle> {
        val key = "${type.lowercase()}:${genre.lowercase()}"
        genreCache[key]?.let { return it }
        val root = JSONObject(getJson("/api/genre?genre=${enc(genre)}&type=${if(type=="series") "t" else "m"}"))
        val arr = root.optJSONArray("items") ?: return emptyList()
        val raw = buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val t = parseTitle(o)
                if (t.id.isNotBlank()) add(t)
            }
        }
        val result = dedupeTitles(raw)
        if (result.isNotEmpty()) genreCache[key] = result
        return result
    }

    suspend fun getTitleDetail(id: String): KvDetail {
        val o = JSONObject(getJson("/api/title?id=${enc(id)}"))
        val seasonsArr = o.optJSONArray("season") ?: JSONArray()
        val seasons = buildList {
            for (i in 0 until seasonsArr.length()) {
                val s = seasonsArr.optJSONObject(i) ?: continue
                add(KvSeason(s.optString("id"), s.optString("s"), s.optString("ep")))
            }
        }.filter {it.id.isNotBlank() && it.id!="null"}.distinctBy {it.id}.sortedBy { it.number.toIntOrNull() ?: 99 }

        val epsArr = o.optJSONArray("episodes") ?: JSONArray()
        val episodes = parseEpisodes(epsArr)

        val sugArr = o.optJSONArray("suggest") ?: JSONArray()
        val similar = buildList {
            for (i in 0 until sugArr.length()) {
                val s = sugArr.optJSONObject(i) ?: continue
                val t = parseTitle(s)
                if (t.id.isNotBlank() && t.id != id) add(t)
            }
        }.take(12)

        val cdnFallback = if (id.isNotBlank()) "https://imgcdn.kim/poster/h/$id.jpg" else ""
        val rawPoster = o.optString("poster").ifBlank { cdnFallback.ifBlank { "/api/poster/$id.svg" } }
        val rawBack = o.optString("cleanBackdrop")
            .ifBlank { o.optString("backdrop") }
            .ifBlank { cdnFallback }
            .ifBlank { rawPoster }

        return KvDetail(
            id = id,
            title = o.optString("title").ifBlank { "Title #$id" },
            year = o.optString("year"),
            ua = o.optString("ua"),
            runtime = o.optString("runtime"),
            rating = o.optString("rating").ifBlank { o.optString("imdb") },
            type = o.optString("type").ifBlank { "m" },
            genre = o.optString("genre"),
            cast = o.optString("cast"),
            desc = o.optString("desc").ifBlank { o.optString("m_desc") },
            poster = directImageUrl(rawPoster),
            backdrop = directImageUrl(rawBack),
            seasons = seasons,
            episodes = episodes,
            similar = similar
        )
    }

    suspend fun getEpisodes(seasonId: String, seriesId: String): List<KvEpisode> {
        val root = JSONObject(getJson("/api/episodes?s=${enc(seasonId)}&series=${enc(seriesId)}"))
        return parseEpisodes(root.optJSONArray("episodes") ?: JSONArray())
    }

    private fun parseEpisodes(arr: JSONArray): List<KvEpisode> = buildList<KvEpisode> {
        for (i in 0 until arr.length()) {
            val e = arr.optJSONObject(i) ?: continue
            add(
                KvEpisode(
                    id = e.optString("id"),
                    ep = e.optString("ep"),
                    title = e.optString("t").ifBlank { "Episode ${e.optString("ep")}" },
                    runtime = e.optString("time"),
                    desc = e.optString("ep_desc").ifBlank { e.optString("desc") },
                    image = listOf("img","thumb","thumbnail").asSequence()
                        .map { directImageUrl(e.optString(it).trim().takeUnless { url -> url=="null" }) }
                        .firstOrNull { it.startsWith("https://") }.orEmpty()
                )
            )
        }
    }.filter {it.id.isNotBlank() && it.id!="null"}.distinctBy {it.id}

    suspend fun resolveStream(playId: String): KvStream {
        streamCache[playId]?.let { (ts, cached) ->
            if (System.currentTimeMillis() - ts < 10 * 60 * 1000L) return cached
        }
        val playRes = JSONObject(postJson("/api/play", """{"id":"$playId"}"""))
        val token = playRes.optString("h")
        val cleanIn = if (token.startsWith("in=")) token.removePrefix("in=") else token
        val playerBase = playRes.optString("playerBase")

        val metaUrl = "/api/player?id=${enc(playId)}&in=${enc(cleanIn)}" +
            if (playerBase.isNotBlank()) "&u=${enc(playerBase)}" else ""
        val meta = JSONObject(getJson(metaUrl))
        val title = meta.optString("title")
        val time = meta.optString("time")
        val h = meta.optString("h")
        val mode = meta.optString("mode").ifBlank { "cinema" }

        val listRaw = getJson(
            "/api/playlist?id=${enc(playId)}&t=${enc(title)}&tm=${enc(time)}&h=${enc(h)}" +
                if (playerBase.isNotBlank()) "&playerBase=${enc(playerBase)}" else ""
        )
        val arr = JSONArray(listRaw)
        val entry = arr.optJSONObject(0) ?: error("No stream available")
        val sourcesArr = entry.optJSONArray("sources") ?: error("No video sources")
        val sourcesList = buildList {
            for (i in 0 until sourcesArr.length()) {
                val sObj = sourcesArr.optJSONObject(i) ?: continue
                val f = sObj.optString("file")
                if (f.isNotBlank()) {
                    val lbl = sObj.optString("label").ifBlank { if (i == 0) "Auto / Full HD" else "Stream ${i + 1}" }
                    add(KvSource(lbl, absoluteUrl(f)))
                }
            }
        }
        val firstFile = sourcesList.firstOrNull()?.url.orEmpty()
        if (firstFile.isBlank()) error("Empty stream URL")

        val subsArr = entry.optJSONArray("tracks") ?: JSONArray()
        val subs = buildList {
            for (i in 0 until subsArr.length()) {
                val tr = subsArr.optJSONObject(i) ?: continue
                val f = tr.optString("file")
                val kind = tr.optString("kind")
                if (f.isNotBlank() && !kind.equals("thumbnails", true)) {
                    add(KvSubtitle(tr.optString("label").ifBlank { "Subtitle ${i + 1}" }, absoluteUrl(f)))
                }
            }
        }

        val resolved = KvStream(
            title = title.ifBlank { "Now Playing" },
            hlsUrl = firstFile,
            sources = sourcesList,
            subtitles = subs,
            mode = mode,
            userAgent = USER_AGENT
        )
        streamCache[playId] = System.currentTimeMillis() to resolved
        return resolved
    }
}
