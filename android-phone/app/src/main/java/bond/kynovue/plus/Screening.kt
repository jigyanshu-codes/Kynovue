package bond.kynovue.plus

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.media3.common.Player
import kotlinx.coroutines.*
import org.json.JSONObject
import kotlin.math.abs

private const val endpoint="/api/together"

@Composable
internal fun JoinRoom(onJoin:(PlayRequest)->Unit) {
    var invite by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var visible by remember { mutableStateOf(false) }
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    GlassAction(onClick={visible=true}) {Text("Join Watch Together",color=Color.White)}
    if(visible) AlertDialog(shape=PanelShape,onDismissRequest={visible=false},title={Text("Join room")},text={
        Column {
            Text("Paste a Kynovue invite. Playback will follow the host.")
            OutlinedTextField(invite,{invite=it.take(120)},label={Text("Invite link or room code")},singleLine=true)
        }
    },confirmButton={
        PrimaryAction(enabled=!busy,onClick={
            busy=true
            scope.launch {
                runCatching {
                    val key=invite.trim().removePrefix("https://kynovue.bond/player#room=")
                    require(key.matches(Regex("[0-9a-f]{32}")))
                    val video=fetch("$endpoint/$key").getString("video")
                    require(video.matches(Regex("[0-9]+|tmdb-[em]-[0-9-]+")))
                    PlayRequest(video,video,"Watch Together",room=key)
                }.onSuccess { if(visible){visible=false;invite="";onJoin(it)} }
                    .onFailure {context.message("Check the invite or ask the host to start a new room")}
                busy=false
            }
        }) {Text("Join")}
    },dismissButton={TextButton(shape=ActionShape,onClick={visible=false}){Text("Cancel")}})
}

@Composable
internal fun BoxScope.Screening(player:Player, request:PlayRequest, store:LocalStore, show:Boolean, position:Long, duration:Long) {
    val context=LocalContext.current
    var settings by remember {mutableStateOf(false)}
    var room by remember {mutableStateOf(request.room)}
    var host by remember {mutableStateOf("")}
    var busy by remember {mutableStateOf(false)}
    val scope=rememberCoroutineScope()
    val introKey="opening_"+request.parentId
    val endKey="ending_"+request.playId
    var intro by remember {mutableLongStateOf(store.marker(introKey))}
    var credits by remember {mutableLongStateOf(store.marker(endKey))}
    fun snapshot()=JSONObject().put("video",request.playId).put("position",player.currentPosition.coerceAtLeast(0)/1000.0)
        .put("paused",!player.isPlaying).put("rate",player.playbackParameters.speed.toDouble().coerceIn(0.5,2.0))
    LaunchedEffect(room,host) {
        if(room.isBlank()) return@LaunchedEffect
        var failures=0
        while(isActive) {
            try {
                if(host.isNotBlank()) send("$endpoint/$room",snapshot().put("host",host))
                else {
                    val state=fetch("$endpoint/$room")
                    ensureActive()
                    val age=state.getLong("now")-state.getLong("at")
                    check(age<12000)
                    val playing=!state.getBoolean("paused")
                    val rate=state.getDouble("rate").toFloat()
                    val target=(state.getDouble("position")*1000).toLong()+if(playing) (age*rate).toLong() else 0L
                    if(player.duration>0 && abs(target-player.currentPosition)>1400) player.seekTo(target.coerceIn(0L,player.duration))
                    if(player.playbackParameters.speed!=rate) player.setPlaybackSpeed(rate)
                    player.playWhenReady=playing
                }
                failures=0
            } catch(e:CancellationException) {throw e}
            catch(e:Exception) {
                if(++failures>=3) {
                    context.message("Room disconnected")
                    room="";host=""
                    break
                }
            }
            delay(2000)
        }
    }
    if(show) IconButton(onClick={settings=true},modifier=Modifier.align(androidx.compose.ui.Alignment.TopEnd)
        .padding(top=12.dp,end=16.dp).size(ActionHeight).glass()) {
        Glyph(R.drawable.kv_settings,"Watch Together and skip options",
            tint=if(room.isBlank()) Color.White else Color(0xffff626b))
    }
    val opening=position<intro && intro<duration/2
    val closing=position>=credits && credits>duration/2 && position<duration-1000
    if(opening||closing) PrimaryAction(onClick={player.seekTo(if(opening) intro else duration)},
        modifier=Modifier.align(androidx.compose.ui.Alignment.BottomEnd).padding(end=18.dp,bottom=94.dp),
        colors=ButtonDefaults.buttonColors(containerColor=Color.White)) {
        Text(if(opening) "Skip Intro" else "Skip Credits",color=Color.Black)
    }
    if(settings) AlertDialog(shape=PanelShape,onDismissRequest={settings=false},title={Text("Playback options")},text={
        Column {
            if(room.isBlank()) PrimaryAction(enabled=!busy,onClick={
                busy=true
                scope.launch {
                    runCatching {send(endpoint,snapshot())}.onSuccess {
                        host=it.getString("host")
                        room=it.getString("room")
                        context.shareLink("https://kynovue.bond/player#room="+room)
                    }.onFailure { context.message("Couldn’t start a room") }
                    busy=false
                }
            }) { Text("Start Watch Together") }
            else Row {
                if(host.isNotBlank()) TextButton(shape=ActionShape,onClick={context.shareLink("https://kynovue.bond/player#room="+room)}) {Text("Invite",color=Color.White)}
                TextButton(shape=ActionShape,onClick={
                    val token=host
                    val key=room
                    room="";host=""
                    if(token.isNotEmpty()) scope.launch { runCatching {send("$endpoint/$key",JSONObject().put("host",token).put("end",true))} }
                }) {Text(if(host.isBlank()) "Leave room" else "End room",color=Color.White)}
            }
            Text("Pause at the end of the intro or beginning of the credits to save a skip point.",color=Color.LightGray)
            if(position in 1L until duration/2) TextButton(shape=ActionShape,onClick={intro=position;store.mark(introKey,intro);settings=false}) { Text("Intro ends here",color=Color.White) }
            if(position>duration/2 && position<duration) TextButton(shape=ActionShape,onClick={credits=position;store.mark(endKey,credits);settings=false}) { Text("Credits begin here",color=Color.White) }
            if(intro>0 || credits>0) TextButton(shape=ActionShape,onClick={intro=0;credits=0;store.mark(introKey,0);store.mark(endKey,0)}) {Text("Reset skip points",color=Color.White)}
        }
    },confirmButton={TextButton(shape=ActionShape,onClick={settings=false}){Text("Done",color=Color.White)}})
}

internal suspend fun syncHistory(entry:WatchProgress) {
    if(Account.user==null) return
    val body=JSONObject().put("id",entry.parentId).put("playId",entry.playId).put("title",entry.title)
        .put("subtitle",entry.subtitle).put("type",entry.type).put("backdrop",entry.backdrop)
        .put("position",entry.positionMs/1000.0).put("duration",entry.durationMs/1000.0)
    runCatching {send("/api/user/history",JSONObject().put("entry",body))}
}
