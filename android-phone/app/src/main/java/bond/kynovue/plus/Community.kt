package bond.kynovue.plus

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject
import org.jsoup.Jsoup

internal fun Context.message(text:String) = Toast.makeText(this,text,Toast.LENGTH_SHORT).show()
internal fun Context.shareLink(url:String) {
    startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
        type="text/plain"
        putExtra(Intent.EXTRA_TEXT,url)
    },"Share with"))
}

internal suspend fun fetch(path:String) = JSONObject(KynovueApi.getJson(path))
internal suspend fun send(path:String, body:JSONObject) = JSONObject(KynovueApi.postJson(path,body.toString()))
internal fun JSONArray?.objects() = List(this?.length() ?: 0) { this?.optJSONObject(it) }.filterNotNull()
internal fun JSONObject.titles(field:String) = optJSONArray(field).objects().map(KynovueApi::parseTitle).distinctBy { it.id }

internal object Account {
    var user by mutableStateOf<JSONObject?>(null)
    var alerts by mutableStateOf(JSONObject())
    var login by mutableStateOf(false)
    val id get() = user?.optString("id").orEmpty()
    fun load(value:JSONObject?) {
        user=value
        alerts=value?.optJSONObject("reminders") ?: JSONObject()
    }
    suspend fun update(key:String, record:JSONObject?) {
        val owner=id
        check(owner.isNotBlank())
        val response=send("/api/user/reminders",JSONObject().put("id",key).put("account",owner).put("item",record ?: JSONObject.NULL))
        if (owner==id) alerts=response.getJSONObject("reminders")
    }
    suspend fun series(d:KvDetail):JSONObject {
        val season=d.seasons.lastOrNull()
        val eps=if(season==null) d.episodes else KynovueApi.getEpisodes(season.id,d.id)
        check(eps.isNotEmpty())
        return JSONObject().put("title",d.title).put("season",season?.number?.toIntOrNull() ?: 1)
            .put("episodes",JSONArray(eps.map { it.id }))
    }
    suspend fun refresh() {
        val owner=id
        val today=java.text.SimpleDateFormat("yyyy-MM-dd",java.util.Locale.US).format(java.util.Date())
        var available=4
        for (key in alerts.keys().asSequence().toList().sortedBy { alerts.optJSONObject(it)?.optLong("checked") }) {
            if (owner!=id) return
            val old=alerts.optJSONObject(key) ?: continue
            if(old.has("alert") || old.optBoolean("sent")) continue
            runCatching {
                val next=if(old.has("date")) {
                    if(old.getString("date")>today) return@runCatching
                    JSONObject(old.toString()).put("sent",true).put("alert","Release day reached")
                } else {
                    if(System.currentTimeMillis()-old.optLong("checked")<3600000 || available--<=0) return@runCatching
                    val current=series(KynovueApi.getTitleDetail(key))
                    val before=old.getJSONArray("episodes")
                    val after=current.getJSONArray("episodes")
                    val ids=(0 until before.length()).map { before.getString(it) }.toSet()
                    if(current.getInt("season")>old.getInt("season")) current.put("alert","New season")
                    else if((0 until after.length()).any { after.getString(it) !in ids }) current.put("alert","New episode")
                    current
                }
                if(owner==id && alerts.has(key)) update(key,next)
            }
        }
    }
}

@Composable
internal fun LoginDialog() {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var create by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf(false) }
    val scope=rememberCoroutineScope()
    val action=if(create) "Create account" else "Sign in"
    AlertDialog(shape=PanelShape,properties=androidx.compose.ui.window.DialogProperties(securePolicy=androidx.compose.ui.window.SecureFlagPolicy.SecureOn),onDismissRequest={ if(!busy) Account.login=false },containerColor=Color(0xff18181d),
        title={Text(action)},text={
            Column(verticalArrangement=Arrangement.spacedBy(10.dp)) {
                Text("Sync your list and get release and episode reminders.",color=Color.LightGray)
                OutlinedTextField(email,{email=it},singleLine=true,label={Text("Email")},keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Email))
                OutlinedTextField(password,{password=it},singleLine=true,label={Text("Password")},visualTransformation=PasswordVisualTransformation(),keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Password))
                if(error) Text("Couldn’t complete that request. Check your details and try again.",color=Color(0xffff9090))
            }
        },confirmButton={
            PrimaryAction(enabled=!busy && email.isNotBlank() && password.length>=6,onClick={
                busy=true
                scope.launch {
                    val route=if(create) "register" else "login"
                    runCatching { send("/api/auth/"+route,JSONObject().put("email",email.trim()).put("password",password)).getJSONObject("user") }
                        .onSuccess { Account.load(it); password="";Account.login=false }
                        .onFailure { error=true }
                    busy=false
                }
            }) { Text(if(busy) "Please wait…" else action) }
        },dismissButton={ TextButton(shape=ActionShape,enabled=!busy,onClick={create=!create;error=false}) {Text(if(create) "Sign in" else "Create account",color=Color.White)} })
}

@Composable
internal fun Reminder(id:String, title:String, date:String?=null, detail:KvDetail?=null, modifier:Modifier=Modifier) {
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    var busy by remember(id) { mutableStateOf(false) }
    val saved=Account.alerts.has(id)
    GlassAction(modifier=modifier,enabled=!busy,onClick={
        if(Account.user==null) Account.login=true
        else {
            busy=true
            scope.launch {
                runCatching {
                    val item=when {
                        saved -> null
                        date!=null -> JSONObject().put("title",title).put("date",date)
                        else -> Account.series(requireNotNull(detail))
                    }
                    Account.update(id,item)
                }.onFailure {context.message("Couldn’t update reminder")}
                busy=false
            }
        }
    }) {
        Glyph(if(saved) R.drawable.kv_reminder_set else R.drawable.kv_remind_me,modifier=Modifier.size(18.dp))
        Spacer(Modifier.width(6.dp))
        Text(if(busy) "Saving…" else if(saved) "Reminder set" else if(date!=null) "Remind me" else "Follow series",color=Color.White)}
}

@Composable
internal fun NewScreen(open:(KvTitle)->Unit,join:(PlayRequest)->Unit) {
    var movies by remember { mutableStateOf<List<JSONObject>?>(null) }
    var trending by remember { mutableStateOf(emptyList<KvTitle>()) }
    val scope=rememberCoroutineScope()
    val context=LocalContext.current
    LaunchedEffect(Unit) {
        launch { trending=runCatching {fetch("/api/trending").titles("items")}.getOrDefault(emptyList()) }
        movies=runCatching {fetch("/api/upcoming").optJSONArray("items").objects()}.getOrDefault(emptyList())
    }
    LazyColumn(Modifier.fillMaxSize().statusBarsPadding(),contentPadding=PaddingValues(16.dp), verticalArrangement=Arrangement.spacedBy(14.dp)) {
        item { Text("New & Popular",fontSize=27.sp,fontWeight=FontWeight.Bold) }
        item {JoinRoom(join)}
        if(Account.user==null) item { GlassAction(onClick={Account.login=true}) { Text("Sign in for reminders",color=Color.White) } }
        items(Account.alerts.keys().asSequence().toList(),key={it}) { key ->
            val record=Account.alerts.optJSONObject(key)
            if(record!=null) Row(Modifier.fillMaxWidth().glass(panel=true).padding(12.dp)) {
                Column(Modifier.weight(1f).clickable {open(KvTitle(key,record.optString("title")))}) {
                    Text(record.optString("alert").ifBlank { record.optString("date").ifBlank {"Following"} },color=Color(0xffff9299),fontSize=12.sp)
                    Text(record.optString("title"),fontWeight=FontWeight.Bold)
                }
                TextButton(shape=ActionShape,onClick={scope.launch {runCatching {Account.update(key,null)}.onFailure {context.message("Couldn’t remove reminder")} }}) {Text("Remove",color=Color.LightGray)}
            }
        }
        if(trending.isNotEmpty()) item {
            Text("Trending now",fontWeight=FontWeight.Bold,fontSize=20.sp)
            Spacer(Modifier.height(10.dp))
            LazyRow(horizontalArrangement=Arrangement.spacedBy(10.dp)) { items(trending) { t -> LandscapeCard(t){open(t)} } }
        }
        item { Text("Coming Soon",fontWeight=FontWeight.Bold,fontSize=20.sp);Text("Movie release dates from TMDB. Streaming dates may vary.",fontSize=12.sp,color=Color.LightGray) }
        if(movies==null) item {LinearProgressIndicator(Modifier.fillMaxWidth())}
        if(movies?.isEmpty()==true) item {Text("No upcoming releases available right now.")}
        items(movies.orEmpty()) { m ->
            Column(Modifier.fillMaxWidth().glass(panel=true)) {
                AsyncImage(m.optString("image"),m.optString("title"),Modifier.fillMaxWidth().aspectRatio(1.78f),contentScale=ContentScale.Crop)
                Row(Modifier.fillMaxWidth().padding(12.dp),verticalAlignment=androidx.compose.ui.Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(m.optString("date"),color=Color(0xffff9299),fontSize=12.sp)
                        Text(m.optString("title"),fontWeight=FontWeight.Bold,maxLines=2,overflow=TextOverflow.Ellipsis)
                    }
                    Reminder(m.getString("id"),m.getString("title"),m.getString("date"))
                }
            }
        }
    }
}

internal suspend fun facets():List<Pair<String,String>> = withContext(Dispatchers.IO) {
    Jsoup.parse(KynovueApi.getJson("/browse")).select(".facets a").map {
        it.attr("href") to it.select("b").text()
    }.filter { it.first.matches(Regex("/(genre|language|collection)/[a-z0-9-]+")) }
}
internal suspend fun category(path:String):List<KvTitle> = withContext(Dispatchers.IO) {
    require(path.matches(Regex("/(genre|language|collection)/[a-z0-9-]+")))
    Jsoup.parse(KynovueApi.getJson(path)).select(".shelf .tile").map { card ->
        val id=card.attr("href").substringAfterLast('/')
        val image=card.select("img").attr("src")
        KvTitle(id,card.select("b").text(),card.attr("data-year"),card.attr("data-type"),poster=image,backdrop=image)
    }
}

internal fun fuzzy(query:String, pool:List<KvTitle>):List<KvTitle> {
    val q=query.lowercase().filter { it.isLetterOrDigit() }
    if(q.length !in 3..48) return emptyList()
    val limit=if(q.length<6) 1 else 2
    return pool.distinctBy {it.id}.filter { t->
        var cost=IntArray(q.length+1){it}
        for(c in t.title.lowercase().filter{it.isLetterOrDigit()}.take(q.length+limit)) {
            val next=IntArray(cost.size)
            next[0]=cost[0]+1
            for(i in q.indices) next[i+1]=minOf(cost[i+1]+1,next[i]+1,cost[i]+if(c==q[i]) 0 else 1)
            cost=next
            if(cost.last()<=limit) break
        }
        cost.last()<=limit
    }.take(24)
}
