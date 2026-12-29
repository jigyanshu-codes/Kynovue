package bond.kynovue.tv

import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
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
    data class Player(val playId: String, val returnId: String, val title: String = "") : TvScreen()
}

private val BgCanvas = Color(0xFF09090B)
private val CardBg = Color(0xFF141418)
private val AccentRed = Color(0xFFE50914)
private val MutedText = Color(0xFFA1A1AA)
private val BtnSecondaryBg = Color(0xCC2C2C32)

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
                        onQuickPlay = { id, title -> screen = TvScreen.Player(id, id, title) }
                    )
                    TvScreen.Search -> SearchScreen(
                        onBack = { screen = TvScreen.Home },
                        onOpenDetail = { id -> screen = TvScreen.Detail(id) }
                    )
                    is TvScreen.Detail -> DetailScreen(
                        id = s.id,
                        onBack = { screen = TvScreen.Home },
                        onPlay = { playId, title -> screen = TvScreen.Player(playId, s.id, title) }
                    )
                    is TvScreen.Player -> PlayerScreen(
                        playId = s.playId,
                        fallbackTitle = s.title,
                        onBack = { screen = TvScreen.Detail(s.returnId) }
                    )
                }
            }
        }
    }
}

/**
 * Unmistakable Android TV D-pad focusable button.
 * Every button scales up and flips fill + adds a crisp border when focused.
 */
@OptIn(ExperimentalTvMaterial3Api::class)
@Composable
fun TvActionButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    primary: Boolean = false,
    icon: ImageVector? = null
) {
    var focused by remember { mutableStateOf(false) }
    val container = if (primary) Color.White else BtnSecondaryBg
    val fgColor = if (primary || focused) Color.Black else Color.White
    val focusedBorderColor = if (primary) AccentRed else Color.White

    Surface(
        onClick = onClick,
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(4.dp)),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = container,
            contentColor = fgColor,
            focusedContainerColor = Color.White,
            focusedContentColor = Color.Black
        ),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.07f),
        border = ClickableSurfaceDefaults.border(
            focusedBorder = Border(BorderStroke(2.5.dp, focusedBorderColor), shape = RoundedCornerShape(4.dp))
        ),
        modifier = modifier
            .height(42.dp)
            .onFocusChanged { focused = it.isFocused }
    ) {
        Row(
            modifier = Modifier.fillMaxHeight().padding(horizontal = 20.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            if (icon != null) {
                Icon(icon, contentDescription = null, tint = fgColor, modifier = Modifier.size(20.dp))
            }
            Text(
                text = label,
                color = fgColor,
                fontSize = 15.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1
            )
        }
    }
}

@OptIn(ExperimentalTvMaterial3Api::class)
@Composable
fun TvNavTab(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    icon: ImageVector? = null
) {
    var focused by remember { mutableStateOf(false) }
    val fgColor = when {
        focused -> Color.Black
        selected -> Color.White
        else -> Color(0xFFD4D4D8)
    }

    Surface(
        onClick = onClick,
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(6.dp)),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = if (selected) Color(0x30FFFFFF) else Color.Transparent,
            contentColor = fgColor,
            focusedContainerColor = Color.White,
            focusedContentColor = Color.Black
        ),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.08f),
        border = ClickableSurfaceDefaults.border(
            focusedBorder = Border(BorderStroke(2.dp, AccentRed), shape = RoundedCornerShape(6.dp))
        ),
        modifier = Modifier.onFocusChanged { focused = it.isFocused }
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            if (icon != null) {
                Icon(icon, contentDescription = null, tint = fgColor, modifier = Modifier.size(18.dp))
            }
            Text(
                text = label,
                color = fgColor,
                fontSize = 15.sp,
                fontWeight = if (selected || focused) FontWeight.Bold else FontWeight.Medium
            )
        }
    }
}

@OptIn(ExperimentalTvMaterial3Api::class)
@Composable
fun HomeScreen(
    onOpenSearch: () -> Unit,
    onOpenDetail: (String) -> Unit,
    onQuickPlay: (String, String) -> Unit
) {
    var home by remember { mutableStateOf<KvHome?>(null) }
    var featuredDetail by remember { mutableStateOf<KvDetail?>(null) }
    var activeFilter by remember { mutableStateOf("all") } // all | t | m
    var err by remember { mutableStateOf<String?>(null) }
    val playFocus = remember { FocusRequester() }

    LaunchedEffect(Unit) {
        try {
            val h = KynovueApi.getHome()
            home = h
            h.featured?.id?.let { fid ->
                featuredDetail = runCatching { KynovueApi.getTitleDetail(fid) }.getOrNull()
            }
            delay(150)
            runCatching { playFocus.requestFocus() }
        } catch (t: Throwable) {
            err = t.message ?: "Unable to connect"
        }
    }

    if (home == null && err == null) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Text("KYNOVUE", color = AccentRed, fontSize = 28.sp, fontWeight = FontWeight.Black, letterSpacing = 4.sp)
                CircularProgressIndicator(color = AccentRed, strokeWidth = 3.dp)
            }
        }
        return
    }

    err?.let { msg ->
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Text("Could not load Kynovue: $msg", color = Color.White, fontSize = 18.sp)
                TvActionButton(label = "Retry", primary = true, onClick = { err = null; home = null })
            }
        }
        return
    }

    val data = home ?: return
    val visibleRows = remember(data, activeFilter) {
        if (activeFilter == "all") data.rows
        else data.rows.mapNotNull { r ->
            val filtered = r.items.filter { it.type == activeFilter || it.type.isBlank() }
            if (filtered.isEmpty()) null else KvRow(r.title, filtered)
        }
    }

    val heroTitle = featuredDetail?.title ?: data.featured?.title.orEmpty()
    val heroBack = featuredDetail?.backdrop?.ifBlank { data.featured?.backdrop } ?: data.featured?.backdrop.orEmpty()
    val heroDesc = featuredDetail?.desc?.ifBlank { data.featured?.desc } ?: data.featured?.desc.orEmpty()
    val heroType = featuredDetail?.type ?: data.featured?.type ?: "m"
    val heroMeta = listOfNotNull(
        featuredDetail?.year?.ifBlank { data.featured?.year }?.takeIf { !it.isNullOrBlank() },
        featuredDetail?.ua?.takeIf { it.isNotBlank() },
        featuredDetail?.runtime?.takeIf { it.isNotBlank() },
        featuredDetail?.genre?.takeIf { it.isNotBlank() }
    ).joinToString("  •  ")
    val heroPlayId = if (heroType == "t" && !featuredDetail?.episodes.isNullOrEmpty()) {
        featuredDetail!!.episodes.first().id
    } else {
        data.featured?.id.orEmpty()
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 52.dp)
    ) {
        item {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(378.dp)
            ) {
                if (heroBack.isNotBlank()) {
                    AsyncImage(
                        model = heroBack,
                        contentDescription = heroTitle,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                }
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.horizontalGradient(listOf(Color(0xF009090B), Color(0x8809090B), Color.Transparent))
                        )
                )
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(listOf(Color(0xAA09090B), Color.Transparent, BgCanvas))
                        )
                )

                // Clean Kynovue TV Top Navigation Bar
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 44.dp, vertical = 22.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text(
                        text = "KYNOVUE",
                        color = AccentRed,
                        fontSize = 24.sp,
                        fontWeight = FontWeight.Black,
                        letterSpacing = 2.5.sp,
                        modifier = Modifier.padding(end = 20.dp)
                    )
                    TvNavTab(label = "Home", selected = activeFilter == "all", onClick = { activeFilter = "all" })
                    TvNavTab(label = "Shows", selected = activeFilter == "t", onClick = { activeFilter = "t" })
                    TvNavTab(label = "Movies", selected = activeFilter == "m", onClick = { activeFilter = "m" })
                    Spacer(Modifier.weight(1f))
                    TvNavTab(label = "Search", selected = false, icon = Icons.Rounded.Search, onClick = onOpenSearch)
                }

                // Cinematic Hero Details
                data.featured?.let { feat ->
                    Column(
                        modifier = Modifier
                            .align(Alignment.BottomStart)
                            .padding(horizontal = 44.dp, vertical = 28.dp)
                            .widthIn(max = 580.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text("K", color = AccentRed, fontSize = 16.sp, fontWeight = FontWeight.Black)
                            Text(
                                text = if (heroType == "t") "SERIES" else "FILM",
                                color = Color(0xFFD4D4D8),
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                letterSpacing = 3.sp
                            )
                        }
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = heroTitle,
                            color = Color.White,
                            fontSize = 36.sp,
                            fontWeight = FontWeight.ExtraBold,
                            maxLines = 2,
                            lineHeight = 40.sp
                        )
                        if (heroMeta.isNotBlank()) {
                            Spacer(Modifier.height(6.dp))
                            Text(heroMeta, color = Color(0xFFD4D4D8), fontSize = 13.5.sp, fontWeight = FontWeight.Medium)
                        }
                        if (heroDesc.isNotBlank()) {
                            Spacer(Modifier.height(8.dp))
                            Text(
                                heroDesc,
                                color = Color(0xFFE4E4E7),
                                fontSize = 14.5.sp,
                                maxLines = 2,
                                lineHeight = 20.sp,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        Spacer(Modifier.height(18.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            TvActionButton(
                                label = "Play",
                                primary = true,
                                icon = Icons.Rounded.PlayArrow,
                                onClick = { onQuickPlay(heroPlayId.ifBlank { feat.id }, heroTitle) },
                                modifier = Modifier.focusRequester(playFocus)
                            )
                            TvActionButton(
                                label = "More Info",
                                primary = false,
                                icon = Icons.Rounded.Info,
                                onClick = { onOpenDetail(feat.id) }
                            )
                        }
                    }
                }
            }
        }

        items(visibleRows, key = { it.title }) { row ->
            Column(modifier = Modifier.padding(top = 18.dp)) {
                Text(
                    text = row.title,
                    color = Color.White,
                    fontSize = 19.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(horizontal = 44.dp, vertical = 8.dp)
                )
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 44.dp),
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
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(6.dp)),
        colors = ClickableSurfaceDefaults.colors(containerColor = CardBg),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.07f),
        border = ClickableSurfaceDefaults.border(
            focusedBorder = Border(BorderStroke(2.5.dp, Color.White), shape = RoundedCornerShape(6.dp))
        ),
        modifier = Modifier.width(214.dp)
    ) {
        Column(modifier = Modifier.background(CardBg)) {
            AsyncImage(
                model = item.poster,
                contentDescription = item.title,
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(120.dp)
                    .background(CardBg)
            )
            Text(
                text = item.title,
                color = Color(0xFFF5F5F7),
                fontSize = 13.5.sp,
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
    val inputFocus = remember { FocusRequester() }

    BackHandler { onBack() }

    LaunchedEffect(Unit) {
        delay(150)
        runCatching { inputFocus.requestFocus() }
    }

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

    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 44.dp, vertical = 26.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            TvActionButton(label = "Back", icon = Icons.Rounded.ArrowBack, onClick = onBack)
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("Search movies or shows...", color = MutedText) },
                singleLine = true,
                colors = OutlinedTextFieldDefaults.colors(
                    focusedTextColor = Color.White,
                    unfocusedTextColor = Color.White,
                    focusedBorderColor = AccentRed,
                    unfocusedBorderColor = Color(0x55FFFFFF),
                    focusedContainerColor = CardBg,
                    unfocusedContainerColor = CardBg
                ),
                modifier = Modifier.weight(1f).focusRequester(inputFocus)
            )
        }
        Spacer(Modifier.height(22.dp))
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = AccentRed)
            }
        } else {
            LazyVerticalGrid(
                columns = GridCells.Fixed(4),
                verticalArrangement = Arrangement.spacedBy(18.dp),
                horizontalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                items(results, key = { it.id }) { item ->
                    TvPosterCard(item = item, onClick = { onOpenDetail(item.id) })
                }
            }
        }
    }
}

@OptIn(ExperimentalTvMaterial3Api::class)
@Composable
fun DetailScreen(id: String, onBack: () -> Unit, onPlay: (String, String) -> Unit) {
    var detail by remember { mutableStateOf<KvDetail?>(null) }
    var episodes by remember { mutableStateOf<List<KvEpisode>>(emptyList()) }
    var selectedSeason by remember { mutableStateOf<KvSeason?>(null) }
    var loadingEps by remember { mutableStateOf(false) }
    val playFocus = remember { FocusRequester() }

    BackHandler { onBack() }

    LaunchedEffect(id) {
        val d = runCatching { KynovueApi.getTitleDetail(id) }.getOrNull()
        detail = d
        if (d != null) {
            episodes = d.episodes
            selectedSeason = d.seasons.firstOrNull()
            delay(150)
            runCatching { playFocus.requestFocus() }
        }
    }

    LaunchedEffect(selectedSeason?.id) {
        val s = selectedSeason ?: return@LaunchedEffect
        val d = detail ?: return@LaunchedEffect
        if (d.seasons.firstOrNull()?.id == s.id && d.episodes.isNotEmpty()) {
            episodes = d.episodes
            return@LaunchedEffect
        }
        loadingEps = true
        episodes = runCatching { KynovueApi.getEpisodes(s.id, d.id) }.getOrDefault(emptyList())
        loadingEps = false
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
                .background(Brush.horizontalGradient(listOf(Color(0xF809090B), Color(0xD809090B), Color(0x6609090B))))
        )
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(horizontal = 46.dp, vertical = 28.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                TvActionButton(label = "Back", icon = Icons.Rounded.ArrowBack, onClick = onBack)
                Spacer(Modifier.height(16.dp))
                Text(d.title, color = Color.White, fontSize = 38.sp, fontWeight = FontWeight.ExtraBold)
                Spacer(Modifier.height(6.dp))
                Text(
                    listOf(d.year, d.ua, d.runtime, d.genre).filter { it.isNotBlank() }.joinToString("  •  "),
                    color = MutedText,
                    fontSize = 14.5.sp
                )
                Spacer(Modifier.height(10.dp))
                Text(
                    d.desc,
                    color = Color(0xFFE4E4E7),
                    fontSize = 15.5.sp,
                    lineHeight = 22.sp,
                    modifier = Modifier.widthIn(max = 640.dp)
                )
                Spacer(Modifier.height(18.dp))
                val playId = if (d.type == "t" && episodes.isNotEmpty()) episodes.first().id else d.id
                TvActionButton(
                    label = if (d.type == "t") "Play Episode 1" else "Play",
                    primary = true,
                    icon = Icons.Rounded.PlayArrow,
                    onClick = { onPlay(playId, d.title) },
                    modifier = Modifier.focusRequester(playFocus)
                )
            }

            if (d.type == "t" && d.seasons.isNotEmpty()) {
                item {
                    Spacer(Modifier.height(14.dp))
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        items(d.seasons, key = { it.id }) { s ->
                            TvNavTab(
                                label = "Season ${s.number}",
                                selected = selectedSeason?.id == s.id,
                                onClick = { selectedSeason = s }
                            )
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                }
            }

            if (loadingEps) {
                item {
                    CircularProgressIndicator(color = AccentRed, modifier = Modifier.padding(16.dp))
                }
            } else if (d.type == "t" && episodes.isNotEmpty()) {
                items(episodes, key = { it.id }) { ep ->
                    Surface(
                        onClick = { onPlay(ep.id, "${d.title} • E${ep.ep} ${ep.title}") },
                        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(8.dp)),
                        colors = ClickableSurfaceDefaults.colors(
                            containerColor = Color(0xCC18181C),
                            focusedContainerColor = Color(0xFF2B2B32)
                        ),
                        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.02f),
                        border = ClickableSurfaceDefaults.border(
                            focusedBorder = Border(BorderStroke(2.dp, Color.White), shape = RoundedCornerShape(8.dp))
                        ),
                        modifier = Modifier.widthIn(max = 760.dp).fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 14.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f).padding(end = 16.dp)) {
                                Text("${ep.ep}. ${ep.title}", color = Color.White, fontSize = 15.5.sp, fontWeight = FontWeight.Bold)
                                if (ep.desc.isNotBlank()) {
                                    Spacer(Modifier.height(4.dp))
                                    Text(ep.desc, color = Color(0xFFB3B3BC), fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                }
                            }
                            Text(ep.runtime, color = MutedText, fontSize = 13.5.sp, fontWeight = FontWeight.Medium)
                        }
                    }
                }
            }
        }
    }
}
