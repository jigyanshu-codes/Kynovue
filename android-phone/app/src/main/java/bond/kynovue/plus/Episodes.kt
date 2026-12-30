package bond.kynovue.plus

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.ensureActive

@Stable
internal class EpisodeSelection {
    var season by mutableStateOf<String?>(null)
    var episodes by mutableStateOf(emptyList<KvEpisode>())
    var loading by mutableStateOf(false)
    var retry by mutableIntStateOf(0)
}

@Composable
internal fun rememberEpisodes(detail:KvDetail?, initialSeason:String?=null):EpisodeSelection {
    val state=remember(detail,initialSeason) {
        EpisodeSelection().apply {
            season=detail?.seasons?.firstOrNull {it.id==initialSeason}?.id ?: detail?.seasons?.firstOrNull()?.id
            episodes=if(season==detail?.seasons?.firstOrNull()?.id) detail?.episodes.orEmpty() else emptyList()
            loading=season!=null && episodes.isEmpty()
        }
    }
    LaunchedEffect(detail,state.season,state.retry) {
        val season=state.season ?: return@LaunchedEffect
        if(detail==null || state.episodes.isNotEmpty()) return@LaunchedEffect
        val loaded=runCatching { KynovueApi.getEpisodes(season,detail.id) }.getOrDefault(emptyList())
        kotlinx.coroutines.currentCoroutineContext().ensureActive()
        state.episodes=loaded
        state.loading=false
    }
    return state
}

internal fun LazyListScope.episodeRows(detail:KvDetail, state:EpisodeSelection,
    playing:String?=null, onPlay:(KvEpisode)->Unit) {
    if(detail.seasons.isNotEmpty()) item {
        LazyRow(contentPadding=PaddingValues(horizontal=16.dp,vertical=10.dp),
            horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            items(detail.seasons,key={it.id}) { season ->
                val selected=state.season==season.id
                val choose={
                    if(!selected) {
                        state.episodes=emptyList()
                        state.loading=true
                        state.season=season.id
                    }
                }
                if(selected) PrimaryAction(onClick=choose,colors=ButtonDefaults.buttonColors(containerColor=Color.White)) {
                    Text("Season "+season.number,color=Color.Black)
                } else GlassAction(onClick=choose) { Text("Season "+season.number) }
            }
        }
    }
    if(state.loading) item { LinearProgressIndicator(Modifier.fillMaxWidth().padding(horizontal=16.dp)) }
    else if(state.episodes.isEmpty() && state.season!=null) item {
        GlassAction(onClick={state.loading=true;state.retry++},modifier=Modifier.padding(horizontal=16.dp)) {
            Text("Retry loading episodes")
        }
    }
    items(state.episodes,key={"episode-"+it.id}) { ep ->
        val current=ep.id==playing
        Row(Modifier.fillMaxWidth().padding(horizontal=12.dp,vertical=4.dp)
            .then(if(current) Modifier.glass() else Modifier.clip(ActionShape))
            .clickable {onPlay(ep)}.padding(5.dp),verticalAlignment=Alignment.CenterVertically) {
            EpisodeArt(ep,detail)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(ep.title,fontSize=14.sp,fontWeight=FontWeight.Bold,maxLines=2,overflow=TextOverflow.Ellipsis,color=Color.White)
                Text(listOf(if(current) "Playing" else ep.runtime,ep.desc).filter {it.isNotBlank()}.joinToString(" • "),
                    color=Color(0xffbcbcc5),fontSize=12.sp,lineHeight=16.sp,maxLines=2,overflow=TextOverflow.Ellipsis)
            }
            Glyph(R.drawable.kv_play,"Play episode",Modifier.padding(start=6.dp).size(18.dp),Color.White)
        }
    }
}

@Composable
private fun EpisodeArt(ep:KvEpisode,detail:KvDetail) {
    val sources=remember(ep,detail.id) {
        val cdn="https://imgcdn.kim/epimg/150/"+android.net.Uri.encode(ep.id)+".jpg"
        listOf(ep.image,cdn,KynovueApi.BASE_URL+"/api/img?url="+android.net.Uri.encode(cdn)+"&id="+
            android.net.Uri.encode(detail.id),detail.backdrop).filter {it.startsWith("https://")}.distinct()
    }
    var index by remember(sources) {mutableIntStateOf(0)}
    Box(Modifier.width(116.dp).aspectRatio(16f/9).clip(ActionShape).background(Color(0xff27272d))) {
        if(index<sources.size) key(index) {
            AsyncImage(sources[index],ep.title,Modifier.fillMaxSize(),contentScale=ContentScale.Crop,
                onError={index++})
        }
        Text("E"+ep.ep,color=Color.White,fontSize=11.sp,fontWeight=FontWeight.Bold,
            modifier=Modifier.align(Alignment.BottomStart).background(Color(0xbb000000)).padding(horizontal=6.dp,vertical=2.dp))
    }
}
