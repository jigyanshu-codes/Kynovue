package bond.kynovue.plus

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

data class WatchProgress(
    val parentId: String,
    val playId: String,
    val title: String,
    val subtitle: String,
    val backdrop: String,
    val type: String,
    val positionMs: Long,
    val durationMs: Long,
    val updatedAt: Long
) {
    val fraction: Float
        get() = if (durationMs > 0L) (positionMs.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f) else 0f
}

class LocalStore(context: Context) {
    private val prefs = context.getSharedPreferences("kynovue_plus_store", Context.MODE_PRIVATE)

    fun getMyList(): List<KvTitle> {
        val raw = prefs.getString("my_list", "[]") ?: "[]"
        val arr = runCatching { JSONArray(raw) }.getOrDefault(JSONArray())
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val id = o.optString("id")
                if (id.isNotBlank()) {
                    add(
                        KvTitle(
                            id = id,
                            title = o.optString("title"),
                            year = o.optString("year"),
                            type = o.optString("type", "m"),
                            ua = o.optString("ua"),
                            runtime = o.optString("runtime"),
                            rating = o.optString("rating"),
                            poster = o.optString("poster"),
                            backdrop = o.optString("backdrop")
                        )
                    )
                }
            }
        }
    }

    fun isInMyList(id: String): Boolean = getMyList().any { it.id == id }

    fun toggleMyList(item: KvTitle): List<KvTitle> {
        val current = getMyList().toMutableList()
        val removed = current.removeAll { it.id == item.id }
        if (!removed) current.add(0, item)
        saveMyList(current)
        return current
    }

    private fun saveMyList(items: List<KvTitle>) {
        val arr = JSONArray()
        items.take(100).forEach {
            arr.put(
                JSONObject().apply {
                    put("id", it.id)
                    put("title", it.title)
                    put("year", it.year)
                    put("type", it.type)
                    put("ua", it.ua)
                    put("runtime", it.runtime)
                    put("rating", it.rating)
                    put("poster", it.poster)
                    put("backdrop", it.backdrop)
                }
            )
        }
        prefs.edit().putString("my_list", arr.toString()).apply()
    }

    fun getHistory(): List<WatchProgress> {
        val raw = prefs.getString("watch_history", "[]") ?: "[]"
        val arr = runCatching { JSONArray(raw) }.getOrDefault(JSONArray())
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val playId = o.optString("playId")
                if (playId.isNotBlank()) {
                    add(
                        WatchProgress(
                            parentId = o.optString("parentId", playId),
                            playId = playId,
                            title = o.optString("title"),
                            subtitle = o.optString("subtitle"),
                            backdrop = o.optString("backdrop"),
                            type = o.optString("type", "m"),
                            positionMs = o.optLong("positionMs", 0L),
                            durationMs = o.optLong("durationMs", 0L),
                            updatedAt = o.optLong("updatedAt", 0L)
                        )
                    )
                }
            }
        }.sortedByDescending { it.updatedAt }
    }

    fun getProgressFor(playId: String): WatchProgress? = getHistory().firstOrNull { it.playId == playId }

    fun saveProgress(entry: WatchProgress) {
        if (entry.playId.isBlank() || entry.positionMs < 3000L) return
        val current = getHistory().toMutableList()
        current.removeAll { it.parentId == entry.parentId }
        current.add(0, entry)
        val arr = JSONArray()
        current.take(30).forEach {
            arr.put(
                JSONObject().apply {
                    put("parentId", it.parentId)
                    put("playId", it.playId)
                    put("title", it.title)
                    put("subtitle", it.subtitle)
                    put("backdrop", it.backdrop)
                    put("type", it.type)
                    put("positionMs", it.positionMs)
                    put("durationMs", it.durationMs)
                    put("updatedAt", it.updatedAt)
                }
            )
        }
        prefs.edit().putString("watch_history", arr.toString()).apply()
    }

    fun clearHistory() {
        prefs.edit().remove("watch_history").apply()
    }

    fun getAudioPref(): String = prefs.getString("audio_pref", "hi") ?: "hi"

    fun setAudioPref(lang: String) {
        prefs.edit().putString("audio_pref", lang).apply()
    }

    fun getCachedHomeJson(): String? = prefs.getString("cached_home_json", null)

    fun saveCachedHomeJson(json: String) {
        if (json.isNotBlank()) {
            prefs.edit().putString("cached_home_json", json).apply()
        }
    }

    fun getSavedCookie(name: String): String = prefs.getString("cookie_$name", "") ?: ""

    fun saveCookie(name: String, value: String) {
        prefs.edit().putString("cookie_$name", value).apply()
    }
}
