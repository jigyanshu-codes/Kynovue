package bond.kynovue.tv

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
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
    val logo: String = "",
    val backdrop: String = ""
)

data class KvRow(val title: String, val items: List<KvTitle>)
data class KvHome(val featured: KvTitle?, val rows: List<KvRow>)
data class KvSeason(val id: String, val number: String, val epCount: String)
data class KvEpisode(val id: String, val ep: String, val title: String, val runtime: String, val desc: String, val thumbnail: String)
data class KvDetail(
    val id: String,
    val title: String,
    val year: String,
    val ua: String,
    val runtime: String,
    val type: String,
    val genre: String,
    val cast: String,
    val match: String,
    val desc: String,
    val logo: String,
    val backdrop: String,
    val seasons: List<KvSeason>,
    val episodes: List<KvEpisode>,
    val related: List<KvTitle>
)

data class KvSubtitle(val label: String, val url: String)
data class KvStream(
    val title: String,
    val hlsUrl: String,
    val subtitles: List<KvSubtitle>,
    val mode: String,
    val cookieHeader: String,
    val userAgent: String
)

object KynovueApi {
    const val BASE_URL = "https://kynovue.bond"
    const val USER_AGENT =
        "Mozilla/5.0 (Linux; Android 11; SHIELD Android TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

    private val cookieStore = mutableMapOf<String, MutableList<Cookie>>()
    @Volatile private var csrfToken: String = ""
    @Volatile private var sessionReady: Boolean = false

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .cookieJar(object : CookieJar {
            @Synchronized override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
                val list = cookieStore.getOrPut(url.host) { mutableListOf() }
                for (c in cookies) {
                    list.removeAll { it.name == c.name }
                    list.add(c)
                    if (c.name == "kv_csrf") {
                        csrfToken = runCatching { URLDecoder.decode(c.value, "UTF-8") }.getOrDefault(c.value)
                    }
                }
            }

            @Synchronized override fun loadForRequest(url: HttpUrl): List<Cookie> {
                return cookieStore[url.host]?.filter { it.expiresAt > System.currentTimeMillis() } ?: emptyList()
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

    fun getCookieHeader(): String {
        val host = "kynovue.bond"
        return cookieStore[host]?.joinToString("; ") { "${it.name}=${it.value}" } ?: ""
    }

    private fun enc(v: String): String = URLEncoder.encode(v, "UTF-8")

    private suspend fun ensureSession() = withContext(Dispatchers.IO) {
        if (sessionReady && csrfToken.isNotBlank()) return@withContext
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

    private suspend fun getJson(path: String): String = withContext(Dispatchers.IO) {
        ensureSession()
        val req = Request.Builder()
            .url(absoluteUrl(path))
            .header("User-Agent", USER_AGENT)
            .header("x-kv-token", csrfToken)
            .header("Referer", "$BASE_URL/")
            .build()
        client.newCall(req).execute().use { res ->
            if (res.code == 403) {
                sessionReady = false
                ensureSession()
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

    private suspend fun postJson(path: String, jsonBody: String): String = withContext(Dispatchers.IO) {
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
            if (!res.isSuccessful) error("HTTP ${res.code}")
            res.body?.string().orEmpty()
        }
    }

    private fun parseTitle(o: JSONObject): KvTitle {
        val id = o.optString("id")
        val rawPoster = o.optString("poster").ifBlank { "/api/poster/$id.svg" }
        val rawBack = o.optString("cleanBackdrop")
            .ifBlank { o.optString("backdrop") }
            .ifBlank { rawPoster }
        return KvTitle(
            id = id,
            title = o.optString("title").ifBlank { o.optString("t") }.ifBlank { "Title #$id" },
            year = o.optString("year").ifBlank { o.optString("y") },
            type = o.optString("type").ifBlank { o.optString("tp") }.ifBlank { "m" },
            ua = o.optString("ua"),
            runtime = o.optString("runtime"),
            rating = o.optString("rating"),
            desc = o.optString("desc"),
            poster = absoluteUrl(rawPoster),
            logo = absoluteUrl(o.optString("logo").takeUnless { it == "null" }),
            backdrop = absoluteUrl(rawBack)
        )
    }

    suspend fun getHome(): KvHome = withContext(Dispatchers.Default) {
        val root = JSONObject(getJson("/api/home"))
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
                if (items.isNotEmpty()) add(KvRow(title, items.distinctBy { it.id }))
            }
        }
        KvHome(featured, rows)
    }

    suspend fun search(query: String): List<KvTitle> = withContext(Dispatchers.Default) {
        if (query.isBlank()) return@withContext emptyList()
        val root = JSONObject(getJson("/api/search?q=${enc(query.trim())}"))
        val arr = root.optJSONArray("searchResult") ?: return@withContext emptyList()
        buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                add(parseTitle(o))
            }
        }
    }

    suspend fun getGenre(genre: String, type: String): List<KvTitle> {
        val root = JSONObject(getJson("/api/genre?genre=${enc(genre)}&type=${enc(type)}"))
        val arr = root.optJSONArray("items") ?: return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                add(parseTitle(o))
            }
        }
    }

    suspend fun getTitleDetail(id: String): KvDetail = withContext(Dispatchers.Default) {
        val o = JSONObject(getJson("/api/title?id=${enc(id)}"))
        val seasonsArr = o.optJSONArray("season") ?: JSONArray()
        val seasons = buildList {
            for (i in 0 until seasonsArr.length()) {
                val s = seasonsArr.optJSONObject(i) ?: continue
                add(KvSeason(s.optString("id"), s.optString("s"), s.optString("ep")))
            }
        }.sortedBy { it.number.toIntOrNull() ?: 99 }

        val epsArr = o.optJSONArray("episodes") ?: JSONArray()
        val episodes = parseEpisodes(epsArr)
        val rawBack = o.optString("cleanBackdrop")
            .ifBlank { o.optString("backdrop") }
            .ifBlank { o.optString("poster") }
        KvDetail(
            id = id,
            title = o.optString("title").ifBlank { "Title #$id" },
            year = o.optString("year"),
            ua = o.optString("ua"),
            runtime = when (seasons.size) {
                0 -> o.optString("runtime")
                1 -> "1 season"
                else -> "${seasons.size} seasons"
            },
            type = if (seasons.isNotEmpty()) "t" else o.optString("type").ifBlank { "m" },
            genre = o.optString("genre"),
            cast = o.optString("cast"),
            match = o.optString("match"),
            desc = o.optString("desc").ifBlank { o.optString("m_desc") },
            logo = absoluteUrl(o.optString("logo").takeUnless { it == "null" }),
            backdrop = absoluteUrl(rawBack),
            seasons = seasons,
            episodes = episodes,
            related = buildList {
                val suggestions = o.optJSONArray("suggest") ?: JSONArray()
                for (i in 0 until suggestions.length()) {
                    val entry = suggestions.optJSONObject(i) ?: continue
                    val other = entry.optString("id")
                    val title = entry.optString("title")
                    if (other.isBlank() || other == id || title.isBlank() || title.startsWith("Title #")) continue
                    add(parseTitle(entry).copy(
                        poster = absoluteUrl(entry.optString("poster").ifBlank { "https://imgcdn.kim/poster/341/$other.jpg" }),
                        runtime = entry.optString("t"), desc = entry.optString("d")
                    ))
                }
            }.distinctBy { it.id }
        )
    }

    suspend fun getEpisodes(seasonId: String, seriesId: String): List<KvEpisode> = withContext(Dispatchers.Default) {
        val root = JSONObject(getJson("/api/episodes?s=${enc(seasonId)}&series=${enc(seriesId)}"))
        parseEpisodes(root.optJSONArray("episodes") ?: JSONArray())
    }

    private fun parseEpisodes(arr: JSONArray): List<KvEpisode> = buildList {
        for (i in 0 until arr.length()) {
            val e = arr.optJSONObject(i) ?: continue
            add(
                KvEpisode(
                    id = e.optString("id"),
                    ep = e.optString("ep"),
                    title = e.optString("t").ifBlank { "Episode ${e.optString("ep")}" },
                    runtime = e.optString("time"),
                    desc = e.optString("ep_desc"),
                    thumbnail = absoluteUrl(listOf("img", "thumb", "thumbnail").map { e.optString(it) }
                        .firstOrNull { it.isNotBlank() && it != "null" }
                        ?: "https://imgcdn.kim/epimg/150/${enc(e.optString("id"))}.jpg")
                )
            )
        }
    }

    suspend fun resolveStream(playId: String): KvStream {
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
        val sources = entry.optJSONArray("sources") ?: error("No sources")
        val firstFile = sources.optJSONObject(0)?.optString("file").orEmpty()
        if (firstFile.isBlank()) error("Empty stream URL")

        val subsArr = entry.optJSONArray("tracks") ?: JSONArray()
        val subs = buildList {
            for (i in 0 until subsArr.length()) {
                val tr = subsArr.optJSONObject(i) ?: continue
                val f = tr.optString("file")
                if (f.isNotBlank()) {
                    add(KvSubtitle(tr.optString("label").ifBlank { "Subtitle ${i + 1}" }, absoluteUrl(f)))
                }
            }
        }

        return KvStream(
            title = title.ifBlank { "Now Playing" },
            hlsUrl = absoluteUrl(firstFile),
            subtitles = subs,
            mode = mode,
            cookieHeader = getCookieHeader(),
            userAgent = USER_AGENT
        )
    }
}
