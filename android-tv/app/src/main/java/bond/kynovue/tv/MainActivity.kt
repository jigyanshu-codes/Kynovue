package bond.kynovue.tv

import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Border
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.Surface
import coil.compose.AsyncImage
import kotlinx.coroutines.delay

sealed class TvScreen {
    data object Home : TvScreen()
    data object Search : TvScreen()
    data class Detail(val id: String) : TvScreen()
    data class Player(val playId: String, val returnId: String) : TvScreen()
}

private val BgCanvas = Color(0xFF09090B)
private val CardBg = Color(0xFF141418)
private val AccentRed = Color(0xFFE50914)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContent {
            var screen by remember { mutableStateOf<TvScreen>(TvScreen.Home) }
            Box(modifier = Modifier.fillMaxSize().background(BgCanvas)) {
                when (val s = screen) {
                    TvScreen.Home -> HomeScreen(
                        onOpenSearch = { screen = TvScreen.Search },
                        onOpenDetail = { id -> screen = TvScreen.Detail(id) },
                        onQuickPlay = { id -> screen = TvScreen.Player(id, id) }
                    )
                    TvScreen.Search -> SearchScreen(
                        onBack = { screen = TvScreen.Home },
                        onOpenDetail = { id -> screen = TvScreen.Detail(id) }
                    )
                    is TvScreen.Detail -> DetailScreen(
                        id = s.id,
                        onBack = { screen = TvScreen.Home },
                        onPlay = { playId -> screen = TvScreen.Player(playId, s.id) }
                    )
                    is TvScreen.Player -> PlayerScreen(
                        playId = s.playId,
                        onBack = { screen = TvScreen.Detail(s.returnId) }
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalTvMaterial3Api::class)
@Composable
fun HomeScreen(
    onOpenSearch: () -> Unit,
    onOpenDetail: (String) -> Unit,
    onQuickPlay: (String) -> Unit
) {
    var home by remember { mutableStateOf<KvHome?>(null) }
    var err by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        try {
            home = KynovueApi.getHome()
        } catch (t: Throwable) {
            err = t.message ?: "Unable to connect"
        }
    }

    if (home == null && err == null) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(color = AccentRed)
        }
        return
    }

    err?.let { msg ->
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text("Could not load Kynovue: $msg", color = Color.White, fontSize = 18.sp)
            }
        }
        return
    }

    val data = home ?: return
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 48.dp)
    ) {
        item {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(340.dp)
            ) {
                data.featured?.let { feat ->
                    AsyncImage(
                        model = feat.backdrop,
                        contentDescription = feat.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                }
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.horizontalGradient(listOf(Color(0xEE09090B), Color(0x4409090B), Color.Transparent))
                        )
                )
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(listOf(Color(0x8809090B), Color.Transparent, BgCanvas))
                        )
                )
                // Top TV Nav
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 42.dp, vertical = 22.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "KYNOVUE",
                        color = Color.White,
                        fontSize = 20.sp,
                        fontWeight = FontWeight.Black,
                        letterSpacing = 2.sp
                    )
                    Button(
                        onClick = onOpenSearch,
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0x44FFFFFF))
                    ) {
                        Text("Search", color = Color.White)
                    }
                }
                // Hero Copy
                data.featured?.let { feat ->
                    Column(
                        modifier = Modifier
                            .align(Alignment.BottomStart)
                            .padding(horizontal = 42.dp, vertical = 28.dp)
                            .widthIn(max = 520.dp)
                    ) {
                        Text(feat.title, color = Color.White, fontSize = 34.sp, fontWeight = FontWeight.Bold, maxLines = 2)
                        Spacer(Modifier.height(6.dp))
                        if (feat.desc.isNotBlank()) {
                            Text(feat.desc, color = Color(0xFFD4D4D8), fontSize = 14.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                        Spacer(Modifier.height(14.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Button(
                                onClick = { onQuickPlay(feat.id) },
                                colors = ButtonDefaults.buttonColors(containerColor = Color.White)
                            ) {
                                Text("Play", color = Color.Black, fontWeight = FontWeight.Bold)
                            }
                            Button(
                                onClick = { onOpenDetail(feat.id) },
                                colors = ButtonDefaults.buttonColors(containerColor = Color(0x44FFFFFF))
                            ) {
                                Text("More Info", color = Color.White)
                            }
                        }
                    }
                }
            }
        }

        items(data.rows) { row ->
            Column(modifier = Modifier.padding(top = 18.dp)) {
                Text(
                    text = row.title,
                    color = Color.White,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(horizontal = 42.dp, vertical = 8.dp)
                )
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 42.dp),
                    horizontalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    items(row.items, key = { "${row.title}-${it.id}" }) { item ->
                        TvPosterCard(item = item, onClick = { onOpenDetail(item.id) })
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalTvMaterial3Api::class)
@Composable
fun TvPosterCard(item: KvTitle, onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(10.dp)),
        colors = ClickableSurfaceDefaults.colors(containerColor = CardBg),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.07f),
        border = ClickableSurfaceDefaults.border(
            focusedBorder = Border(BorderStroke(2.5.dp, Color.White), shape = RoundedCornerShape(10.dp))
        ),
        modifier = Modifier.width(210.dp)
    ) {
        Column {
            AsyncImage(
                model = item.poster,
                contentDescription = item.title,
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(118.dp)
                    .background(CardBg)
            )
            Text(
                text = item.title,
                color = Color(0xFFF5F5F7),
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp)
            )
        }
    }
}

@Composable
fun SearchScreen(onBack: () -> Unit, onOpenDetail: (String) -> Unit) {
    var query by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<KvTitle>>(emptyList()) }
    var loading by remember { mutableStateOf(false) }

    LaunchedEffect(query) {
        val q = query.trim()
        if (q.isEmpty()) {
            results = emptyList()
            loading = false
            return@LaunchedEffect
        }
        loading = true
        delay(280)
        results = runCatching { KynovueApi.search(q) }.getOrDefault(emptyList())
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 42.dp, vertical = 24.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Button(
                onClick = onBack,
                colors = ButtonDefaults.buttonColors(containerColor = Color(0x33FFFFFF))
            ) {
                Text("Back", color = Color.White)
            }
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("Search movies or shows...", color = Color(0xFFA1A1AA)) },
                singleLine = true,
                colors = OutlinedTextFieldDefaults.colors(
                    focusedTextColor = Color.White,
                    unfocusedTextColor = Color.White,
                    focusedBorderColor = AccentRed,
                    unfocusedBorderColor = Color(0x44FFFFFF)
                ),
                modifier = Modifier.weight(1f)
            )
        }
        Spacer(Modifier.height(20.dp))
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = AccentRed)
            }
        } else {
            LazyVerticalGrid(
                columns = GridCells.Fixed(4),
                verticalArrangement = Arrangement.spacedBy(16.dp),
                horizontalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                items(results, key = { it.id }) { item ->
                    TvPosterCard(item = item, onClick = { onOpenDetail(item.id) })
                }
            }
        }
    }
}

@Composable
fun DetailScreen(id: String, onBack: () -> Unit, onPlay: (String) -> Unit) {
    var detail by remember { mutableStateOf<KvDetail?>(null) }
    var episodes by remember { mutableStateOf<List<KvEpisode>>(emptyList()) }
    var selectedSeason by remember { mutableStateOf<KvSeason?>(null) }

    LaunchedEffect(id) {
        val d = runCatching { KynovueApi.getTitleDetail(id) }.getOrNull()
        detail = d
        if (d != null) {
            episodes = d.episodes
            selectedSeason = d.seasons.firstOrNull()
        }
    }

    if (detail == null) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(color = AccentRed)
        }
        return
    }

    val d = detail ?: return
    Box(modifier = Modifier.fillMaxSize()) {
        AsyncImage(
            model = d.backdrop,
            contentDescription = d.title,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize()
        )
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Brush.horizontalGradient(listOf(Color(0xF509090B), Color(0xCC09090B), Color(0x5509090B))))
        )
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(horizontal = 46.dp, vertical = 28.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                Button(
                    onClick = onBack,
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0x33FFFFFF))
                ) {
                    Text("Back", color = Color.White)
                }
                Spacer(Modifier.height(14.dp))
                Text(d.title, color = Color.White, fontSize = 36.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(6.dp))
                Text(
                    listOf(d.year, d.ua, d.runtime, d.genre).filter { it.isNotBlank() }.joinToString(" • "),
                    color = Color(0xFFA1A1AA),
                    fontSize = 14.sp
                )
                Spacer(Modifier.height(10.dp))
                Text(
                    d.desc,
                    color = Color(0xFFE4E4E7),
                    fontSize = 15.sp,
                    modifier = Modifier.widthIn(max = 620.dp)
                )
                Spacer(Modifier.height(16.dp))
                val playId = if (d.type == "t" && episodes.isNotEmpty()) episodes.first().id else d.id
                Button(
                    onClick = { onPlay(playId) },
                    colors = ButtonDefaults.buttonColors(containerColor = Color.White)
                ) {
                    Text(if (d.type == "t") "Play Episode 1" else "Play", color = Color.Black, fontWeight = FontWeight.Bold)
                }
            }

            if (d.type == "t" && episodes.isNotEmpty()) {
                item {
                    Spacer(Modifier.height(10.dp))
                    Text("Episodes (${selectedSeason?.number?.let { "Season $it" } ?: "Season 1"})", color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                }
                items(episodes, key = { it.id }) { ep ->
                    Button(
                        onClick = { onPlay(ep.id) },
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0x28FFFFFF)),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.widthIn(max = 720.dp).fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text("${ep.ep}. ${ep.title}", color = Color.White, fontWeight = FontWeight.Medium)
                            Text(ep.runtime, color = Color(0xFFA1A1AA))
                        }
                    }
                }
            }
        }
    }
}
