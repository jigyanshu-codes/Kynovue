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
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.material.icons.rounded.ArrowDropDown
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.key.onPreviewKeyEvent
import coil.request.ImageRequest
import coil.imageLoader
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.focusable
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick as semanticClick
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.foundation.Image
import androidx.compose.material3.LocalTextStyle
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.core.content.res.ResourcesCompat
import android.graphics.Paint
import android.graphics.drawable.Drawable
import android.os.SystemClock
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusProperties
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

private val NetflixSans = FontFamily(
    Font(R.font.netflix_sans_300, FontWeight.Light),
    Font(R.font.netflix_sans_400, FontWeight.Normal),
    Font(R.font.netflix_sans_500, FontWeight.Medium),
    Font(R.font.netflix_sans_700, FontWeight.Bold),
    Font(R.font.netflix_sans_900, FontWeight.Black)
)

private val BgCanvas = Color(0xFF09090B)
private val CardBg = Color(0xFF141418)
private val AccentRed = Color(0xFFE50914)
private val MutedText = Color(0xFFA1A1AA)
private val BtnSecondaryBg = Color(0xE334343A)

// TV defaults pivot each focused item toward the top, even inside the hero.
@OptIn(ExperimentalFoundationApi::class)
private class EdgeScroll(val leading: Float = 12f, val trailing: Float = 12f) : BringIntoViewSpec {
    override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float {
        val available = (containerSize - size).coerceAtLeast(0f) / 2
        val start = minOf(leading, available)
        val end = minOf(trailing, available)
        return when {
            offset < start -> offset - start
            offset + size > containerSize - end -> offset + size - containerSize + end
            else -> 0f
        }
    }
}

internal fun Modifier.glassPanel(): Modifier {
    val shape = RoundedCornerShape(18.dp)
    return background(Brush.linearGradient(listOf(Color(0xE22B2B34), Color(0xEB0D0D14))), shape)
        .border(1.dp, Color(0x33FFFFFF), shape)
}

@Composable
internal fun Modifier.enterPanel(): Modifier {
    val progress = remember { Animatable(0f) }
    LaunchedEffect(Unit) { progress.animateTo(1f, tween(155)) }
    return graphicsLayer {
        alpha = .6f + .4f * progress.value
        translationX = (1f - progress.value) * 24.dp.toPx()
    }
}

private data class DetailVisit(val detail: KvDetail, val season: String?, val episode: String?, val focus: String)

// Match the website's priority rows, candidate cap and shuffled ten-title spotlight.
private fun liveSpotlights(catalog: KvHome, filter: String): List<KvTitle> {
    val priority = Regex("top 10|trending|popular|new on|only on|blockbuster", RegexOption.IGNORE_CASE)
    val rows = catalog.rows.filterNot { it.title.startsWith("continue watching", ignoreCase = true) }
    val candidates = (rows.filter { priority.containsMatchIn(it.title) } + rows).asSequence()
        .flatMap { it.items.asSequence() }
        .filter { it.id.isNotBlank() && !it.id.startsWith("tmdb-") && (filter == "all" || it.type == filter) }
        .distinctBy { it.id }.take(28).toList().shuffled().take(10)
    return candidates.ifEmpty { listOfNotNull(catalog.featured) }
}

private class Spotlight(val filter: String, val items: List<KvTitle>) {
    var index by mutableIntStateOf(0)
    var requested by mutableIntStateOf(0)
    fun step(delta: Int) {
        if (items.size > 1) requested = (requested + delta + items.size) % items.size
    }
}

private class BrowseState {
    val visits = mutableListOf<DetailVisit>()
    var relatedFocus: String? = null
    var home by mutableStateOf<KvHome?>(null)
    var featured by mutableStateOf<KvDetail?>(null)
    var spotlight: Spotlight? = null
    var liveCatalog: KvHome? = null
    var catalogTime = 0L
    var searchResults by mutableStateOf<List<KvTitle>>(emptyList())
    var homeTarget = "play"
    var searchTarget = ""
    var detail: KvDetail? = null
    var seasonId: String? = null
    var episodeId: String? = null
    var playlist = emptyList<KvEpisode>()
}

@OptIn(ExperimentalFoundationApi::class)
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContent {
            val state = remember { BrowseState() }
            val saved = rememberSaveableStateHolder()
            var screen by remember { mutableStateOf<TvScreen>(TvScreen.Home) }
            var origin by remember { mutableStateOf<TvScreen>(TvScreen.Home) }
            fun openDetail(id: String) {
                if (screen !is TvScreen.Detail) {
                    origin = screen
                    state.visits.clear()
                } else state.detail?.let { previous ->
                    if (state.visits.size == 12) state.visits.removeAt(0)
                    state.visits.add(DetailVisit(previous, state.seasonId, state.episodeId, id))
                }
                state.relatedFocus = null
                state.detail = state.featured?.takeIf { it.id == id } ?: infoCache.get(id)
                state.playlist = state.detail?.episodes.orEmpty()
                state.seasonId = null
                state.episodeId = null
                saved.removeState("detail")
                screen = TvScreen.Detail(id)
            }
            CompositionLocalProvider(
                LocalTextStyle provides LocalTextStyle.current.copy(fontFamily = NetflixSans),
                LocalBringIntoViewSpec provides remember { EdgeScroll() }
            ) {
                Box(Modifier.fillMaxSize().background(BgCanvas)) {
                    when (val s = screen) {
                        TvScreen.Home -> saved.SaveableStateProvider("home") {
                            // Reserve room above a focused card for its shelf heading.
                            val gutter = with(LocalDensity.current) { 48.dp.toPx() }
                            CompositionLocalProvider(LocalBringIntoViewSpec provides remember(gutter) { EdgeScroll(gutter) }) {
                                HomeScreen(state, { screen = TvScreen.Search }, ::openDetail) { id, parent, title ->
                                    openDetail(parent)
                                    screen = TvScreen.Player(id, parent, title)
                                }
                            }
                        }
                        TvScreen.Search -> saved.SaveableStateProvider("search") {
                            SearchScreen(state, {
                                saved.removeState("search")
                                state.searchTarget = ""
                                state.searchResults = emptyList()
                                screen = TvScreen.Home
                            }, ::openDetail)
                        }
                        is TvScreen.Detail -> saved.SaveableStateProvider("detail") {
                            key(s.id) {
                                DetailScreen(state, s.id, ::openDetail, {
                                    val visit = state.visits.removeLastOrNull()
                                    if (visit == null) screen = origin else {
                                        state.detail = visit.detail
                                        state.seasonId = visit.season
                                        state.episodeId = visit.episode
                                        state.relatedFocus = visit.focus
                                        screen = TvScreen.Detail(visit.detail.id)
                                    }
                                }) { playId, title ->
                                    screen = TvScreen.Player(playId, s.id, title)
                                }
                            }
                        }
                        is TvScreen.Player -> key(s.playId) { PlayerScreen(
                            detail = state.detail, episodes = state.playlist,
                            onEpisode = { ep ->
                                state.episodeId = ep.id
                                screen = TvScreen.Player(ep.id, s.returnId, "${state.detail?.title.orEmpty()}  •  E${ep.ep}  ${ep.title}")
                            },
                            playId = s.playId, fallbackTitle = s.title,
                            onBack = { screen = TvScreen.Detail(s.returnId) }
                        ) }
                    }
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

    Surface(
        onClick = onClick,
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(11.dp)),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = container,
            contentColor = fgColor,
            focusedContainerColor = Color.White,
            focusedContentColor = Color.Black
        ),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.045f),
        border = ClickableSurfaceDefaults.border(
            focusedBorder = Border(BorderStroke(2.5.dp, AccentRed), shape = RoundedCornerShape(11.dp))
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
                val asset = when (icon) {
                    Icons.Rounded.PlayArrow -> R.drawable.kv_play
                    Icons.Rounded.Info -> R.drawable.kv_info
                    Icons.Rounded.ArrowBack -> R.drawable.kv_back
                    else -> null
                }
                if (asset != null) Icon(painterResource(asset), null, Modifier.size(19.dp), tint = fgColor)
                else Icon(icon, null, Modifier.size(20.dp), tint = fgColor)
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
    modifier: Modifier = Modifier,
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
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(12.dp)),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = if (selected) Color(0x30FFFFFF) else Color.Transparent,
            contentColor = fgColor,
            focusedContainerColor = Color.White,
            focusedContentColor = Color.Black
        ),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.08f),
        border = ClickableSurfaceDefaults.border(
            focusedBorder = Border(BorderStroke(2.dp, AccentRed), shape = RoundedCornerShape(12.dp))
        ),
        modifier = modifier.onFocusChanged { focused = it.isFocused }
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            if (icon != null) {
                Icon(painterResource(R.drawable.kv_search), null, Modifier.size(17.dp), tint = fgColor)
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
private fun HomeScreen(
    state: BrowseState,
    onOpenSearch: () -> Unit,
    onOpenDetail: (String) -> Unit,
    onQuickPlay: (String, String, String) -> Unit
) {
    val home = state.home
    var activeFilter by rememberSaveable { mutableStateOf("all") }
    var err by remember { mutableStateOf<String?>(null) }
    var retry by remember { mutableIntStateOf(0) }
    var target by remember { mutableStateOf<String?>(state.homeTarget) }
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    fun heroFocus(modifier: Modifier) = modifier.onFocusChanged {
        if (it.isFocused && (list.firstVisibleItemIndex != 0 || list.firstVisibleItemScrollOffset != 0)) {
            scope.launch { list.scrollToItem(0) }
        }
    }
    LaunchedEffect(retry) {
        try {
            if (home == null) {
                state.home = KynovueApi.getHome()
                state.catalogTime = SystemClock.elapsedRealtime()
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            err = e.message ?: "Unable to connect"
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
                TvActionButton(label = "Retry", modifier = initialFocus(true), primary = true, onClick = { err = null; retry++ })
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

    val context = LocalContext.current
    val atTop by remember { derivedStateOf { list.firstVisibleItemIndex == 0 && list.firstVisibleItemScrollOffset == 0 } }
    val visible = atTop && LocalWindowInfo.current.isWindowFocused
    var rotation by remember(activeFilter) {
        mutableStateOf(state.spotlight?.takeIf { it.filter == activeFilter }
            ?: Spotlight(activeFilter, liveSpotlights(state.liveCatalog ?: data, activeFilter)))
    }
    SideEffect { state.spotlight = rotation }
    var interaction by remember { mutableIntStateOf(0) }
    val slide = rotation.items.getOrNull(rotation.index)
    val featuredDetail = state.featured?.takeIf { it.id == slide?.id }

    suspend fun detailsFor(item: KvTitle): KvDetail? {
        infoCache.get(item.id)?.let { return it }
        return try {
            KynovueApi.getTitleDetail(item.id).also { infoCache.put(item.id, it) }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null // Catalog artwork and metadata remain usable when enrichment fails.
        }
    }

    // Refresh the spotlight source without moving the viewer's browsing shelves.
    LaunchedEffect(visible, activeFilter) {
        while (visible) {
            delay((300_000L - (SystemClock.elapsedRealtime() - state.catalogTime)).coerceAtLeast(0L))
            try {
                val fresh = KynovueApi.getHome()
                val picks = liveSpotlights(fresh, activeFilter)
                if (picks.isNotEmpty()) {
                    state.liveCatalog = fresh
                    rotation = Spotlight(activeFilter, picks)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // Keep the last successful rotation.
            }
            state.catalogTime = SystemClock.elapsedRealtime()
        }
    }
    LaunchedEffect(rotation, rotation.requested, visible) {
        if (!visible) return@LaunchedEffect
        val next = rotation.requested
        val item = rotation.items.getOrNull(next) ?: return@LaunchedEffect
        val detail = detailsFor(item)
        // Commit the displayed title and both action targets together.
        state.featured = detail
        rotation.index = next
    }
    LaunchedEffect(rotation, rotation.index, rotation.requested, visible, interaction) {
        if (!visible || rotation.items.size < 2 || rotation.index != rotation.requested) return@LaunchedEffect
        val next = rotation.items[(rotation.index + 1) % rotation.items.size]
        launch {
            delay(1500)
            val detail = detailsFor(next)
            val art = detail?.backdrop?.ifBlank { next.backdrop } ?: next.backdrop
            val logo = detail?.logo?.ifBlank { next.logo } ?: next.logo
            for (url in listOf(art, logo).filter { it.isNotBlank() }) {
                val width = if (url == art) 1280 else 500
                context.imageLoader.execute(ImageRequest.Builder(context).data(url)
                    .size(width, if (url == art) 720 else 250).build())
            }
        }
        delay(7500)
        rotation.step(1)
    }
    fun Modifier.cycleOn(key: Key, delta: Int) = onPreviewKeyEvent { event ->
        if (event.key != key || rotation.items.size < 2) false else {
            if (event.type == KeyEventType.KeyDown && event.nativeKeyEvent.repeatCount == 0) rotation.step(delta)
            true
        }
    }

    val heroTitle = featuredDetail?.title ?: slide?.title.orEmpty()
    val heroBack = featuredDetail?.backdrop?.ifBlank { slide?.backdrop } ?: slide?.backdrop.orEmpty()
    val heroDesc = featuredDetail?.desc?.ifBlank { slide?.desc } ?: slide?.desc.orEmpty()
    val heroType = featuredDetail?.type ?: slide?.type ?: "m"
    val heroMeta = listOfNotNull(
        featuredDetail?.year?.ifBlank { slide?.year }?.takeIf { !it.isNullOrBlank() },
        featuredDetail?.ua?.takeIf { it.isNotBlank() },
        featuredDetail?.runtime?.takeIf { it.isNotBlank() },
        featuredDetail?.genre?.substringBefore(",")?.takeIf { it.isNotBlank() }
    ).joinToString("  •  ")
    val heroPlayId = if (heroType == "t" && !featuredDetail?.episodes.isNullOrEmpty()) {
        featuredDetail.episodes.first().id
    } else {
        slide?.id.orEmpty()
    }

    LazyColumn(
        state = list,
        modifier = Modifier.fillMaxSize().onPreviewKeyEvent {
            if (atTop && it.type == KeyEventType.KeyDown) interaction++
            false
        },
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
                    Image(painterResource(R.drawable.kv_wordmark), "Kynovue",
                        Modifier.padding(end = 22.dp).width(119.dp).height(31.dp))
                    TvNavTab(modifier = initialFocus(slide == null && target == "play") { target = null }, label = "Home", selected = activeFilter == "all", onClick = { activeFilter = "all" })
                    TvNavTab(label = "Shows", selected = activeFilter == "t", onClick = { activeFilter = "t" })
                    TvNavTab(label = "Movies", selected = activeFilter == "m", onClick = { activeFilter = "m" })
                    Spacer(Modifier.weight(1f))
                    TvNavTab(modifier = initialFocus(target == "search") { target = null }, label = "Search", selected = false,
                        icon = Icons.Rounded.Search, onClick = { state.homeTarget = "search"; onOpenSearch() })
                }

                if (rotation.items.size > 1) {
                    Row(Modifier.align(Alignment.BottomEnd).padding(end = 44.dp, bottom = 40.dp)
                        .background(Color(0x77000000), RoundedCornerShape(20.dp))
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        repeat(rotation.items.size) { n ->
                            val active = n == rotation.index
                            Box(Modifier.height(5.dp).width(if (active) 17.dp else 5.dp)
                                .background(if (active) Color.White else Color(0x70FFFFFF), RoundedCornerShape(3.dp)))
                        }
                    }
                }

                // Cinematic Hero Details
                slide?.let { feat ->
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
                            Image(painterResource(R.drawable.kv_mark), null, Modifier.height(18.dp).width(15.dp))
                            Text(
                                text = if (heroType == "t") "SERIES" else "FILM",
                                color = Color(0xFFD4D4D8),
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                letterSpacing = 3.sp
                            )
                        }
                        Spacer(Modifier.height(4.dp))
                        TitleLogo(featuredDetail?.logo?.ifBlank { feat.logo } ?: feat.logo, heroTitle)
                        if (heroMeta.isNotBlank()) {
                            Spacer(Modifier.height(6.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                val match = featuredDetail?.match.orEmpty()
                                if (match.isNotBlank()) Text(match, color = Color(0xFF67ECA0), fontSize = 14.sp, fontWeight = FontWeight.Bold)
                                Text(heroMeta, color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Medium,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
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
                                onClick = {
                                    state.homeTarget = "play"
                                    if (heroType == "t" && featuredDetail?.episodes.isNullOrEmpty()) onOpenDetail(feat.id)
                                    else onQuickPlay(heroPlayId, feat.id, heroTitle)
                                },
                                modifier = heroFocus(initialFocus(target == "play") { target = null }).cycleOn(Key.DirectionLeft, -1)
                            )
                            TvActionButton(
                                label = "More Info",
                                primary = false,
                                icon = Icons.Rounded.Info,
                                modifier = heroFocus(initialFocus(target == "info") { target = null }).cycleOn(Key.DirectionRight, 1),
                                onClick = { state.homeTarget = "info"; onOpenDetail(feat.id) }
                            )
                        }
                    }
                }
            }
        }

        items(visibleRows, key = { it.title }, contentType = { "shelf" }) { row ->
            Column(modifier = Modifier.padding(top = 18.dp)) {
                Text(
                    text = row.title,
                    color = Color.White,
                    fontSize = 19.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(horizontal = 44.dp, vertical = 8.dp)
                )
                Shelf(row, target, { target = null }) { item ->
                    state.homeTarget = "${row.title}-${item.id}"
                    onOpenDetail(item.id)
                }
            }
        }
    }
}

@Composable
private fun initialFocus(enabled: Boolean, consumed: () -> Unit = {}): Modifier {
    if (!enabled) return Modifier
    val requester = remember { FocusRequester() }
    LaunchedEffect(requester) {
        requester.requestFocus()
        consumed()
    }
    return Modifier.focusRequester(requester)
}

// One focus node per shelf. A held key updates indices without measuring a nested lazy list.
@Composable
private fun Shelf(row: KvRow, target: String?, consumed: () -> Unit, open: (KvTitle) -> Unit) {
    var index by rememberSaveable { mutableIntStateOf(0) }
    var first by rememberSaveable { mutableIntStateOf(0) }
    var active by remember { mutableStateOf(false) }
    val current = index.coerceIn(0, row.items.lastIndex)
    val offset = first.coerceIn(0, (row.items.size - 4).coerceAtLeast(0))
    val item = row.items[current]
    val shift = remember { Animatable(0f) }
    val motionScope = rememberCoroutineScope()
    Row(initialFocus(target == "${row.title}-${item.id}", consumed)
        .fillMaxWidth().padding(horizontal = 44.dp)
        .semantics { contentDescription = item.title; semanticClick { open(item); true } }
        .onFocusChanged {
            active = it.isFocused
            if (active) lastMove = SystemClock.uptimeMillis()
        }
        .onKeyEvent { event ->
            when (event.key) {
                Key.DirectionLeft, Key.DirectionRight -> {
                    if (event.type == KeyEventType.KeyDown) {
                        val now = SystemClock.uptimeMillis()
                        val settled = now - lastMove > 160
                        lastMove = now
                        val previous = first
                        val delta = if (event.key == Key.DirectionRight) 1 else -1
                        index = (index + delta).coerceIn(0, row.items.lastIndex)
                        first = first.coerceIn((index - 3).coerceAtLeast(0), index)
                        if (first != previous && settled) motionScope.launch {
                            shift.snapTo(22f * delta)
                            shift.animateTo(0f, tween(135))
                        }
                    }
                    true
                }
                Key.DirectionCenter, Key.Enter, Key.NumPadEnter -> {
                    if (event.type == KeyEventType.KeyUp) open(row.items[index.coerceIn(0, row.items.lastIndex)])
                    true
                }
                else -> false
            }
        }.focusable().offset { IntOffset(shift.value.dp.roundToPx(), 0) },
        horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        for (slot in 0..3) {
            val card = row.items.getOrNull(offset + slot)
            if (card == null) Spacer(Modifier.weight(1f))
            else key(card.id) {
                PosterArt(card, Modifier.weight(1f), active && current == offset + slot)
            }
        }
    }
}

private val infoCache = android.util.LruCache<String, KvDetail>(24)
private var lastMove = 0L

// Avoid starting network/decode work for shelves that immediately leave the viewport.
@Composable
private fun TvPosterCard(item: KvTitle, modifier: Modifier, onClick: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    PosterArt(item, modifier.width(214.dp)
        .semantics { contentDescription = item.title; semanticClick { onClick(); true } }
        .onFocusChanged {
            focused = it.isFocused
            if (focused) lastMove = SystemClock.uptimeMillis()
        }
        .onKeyEvent {
            if (it.key != Key.DirectionCenter && it.key != Key.Enter && it.key != Key.NumPadEnter) false
            else { if (it.type == KeyEventType.KeyUp) onClick(); true }
        }.focusable(), focused)
}

@Composable
private fun PosterArt(item: KvTitle, modifier: Modifier, focused: Boolean) {
    val context = LocalContext.current
    var artwork by remember(item.poster) { mutableStateOf<Drawable?>(null) }
    var info by remember(item.id) { mutableStateOf(infoCache.get(item.id)) }
    LaunchedEffect(item.poster) {
        while (SystemClock.uptimeMillis() - lastMove < 120) delay(65)
        val request = ImageRequest.Builder(context).data(item.poster).size(288, 162)
            .allowRgb565(true).build()
        artwork = context.imageLoader.execute(request).drawable
    }
    if (focused && info == null) LaunchedEffect(item.id) {
        delay(480)
        try {
            val d = KynovueApi.getTitleDetail(item.id)
            infoCache.put(item.id, d)
            info = d
        } catch (e: CancellationException) { throw e } catch (_: Exception) {
            // Keep catalog metadata when the detail endpoint is unavailable.
        }
    }
    // Animate only after a dwell. No layout or focus bounds change as the card lifts.
    val lift = if (focused) remember(item.id) { Animatable(0f) } else null
    if (lift != null) LaunchedEffect(lift) {
        delay(270)
        lift.animateTo(1f, tween(145))
    }
    val paint = remember {
        Paint(Paint.ANTI_ALIAS_FLAG).apply { typeface = ResourcesCompat.getFont(context, R.font.netflix_sans_700) }
    }
    val clipPath = remember { android.graphics.Path() }
    val lifting = remember(lift) { derivedStateOf { (lift?.value ?: 0f) > 0f } }
    val layer = if (lift == null || !lifting.value) Modifier else Modifier.graphicsLayer {
        scaleX = 1f + .052f * lift.value
        scaleY = scaleX
    }
    Canvas(modifier.height(156.dp).then(layer)) {
        val w = size.width
        val h = size.height
        val bottom = 120.dp.toPx()
        val pad = 10.dp.toPx()
        val radius = 10.dp.toPx()
        drawIntoCanvas { canvas ->
            val c = canvas.nativeCanvas
            c.save()
            clipPath.rewind()
            clipPath.addRoundRect(0f, 0f, w, h, radius, radius, android.graphics.Path.Direction.CW)
            c.clipPath(clipPath)
            c.drawColor(0xFF19191F.toInt())
            artwork?.let {
                it.setBounds(0, 0, w.toInt(), bottom.toInt())
                it.draw(c)
            }
            fun line(value: String, x: Float, y: Float) {
                val n = paint.breakText(value, true, w - pad - x, null)
                c.drawText(if (n >= value.length) value else value.take((n - 2).coerceAtLeast(0)) + "…", x, y, paint)
            }
            if (focused) {
                val more = listOf(info?.runtime.orEmpty().ifBlank { item.runtime },
                    info?.genre.orEmpty().substringBefore(",")).filter { it.isNotBlank() }.joinToString("  •  ")
                val reveal = if (more.isEmpty()) 0f else 18.dp.toPx() * (lift?.value ?: 0f)
                paint.color = 0xF0101015.toInt()
                c.drawRect(0f, bottom - 28.dp.toPx() - reveal, w, bottom, paint)
                val y = bottom - 9.dp.toPx() - reveal
                paint.textSize = 12.sp.toPx()
                val match = info?.match.orEmpty()
                paint.color = 0xFF67ECA0.toInt()
                c.drawText(match, pad, y, paint)
                val x = pad + if (match.isBlank()) 0f else paint.measureText(match) + pad
                paint.color = android.graphics.Color.WHITE
                line(listOf(item.year.ifBlank { info?.year.orEmpty() }, item.ua.ifBlank { info?.ua.orEmpty() })
                    .filter { it.isNotBlank() }.joinToString("   "), x, y)
                if (reveal > 14.dp.toPx()) {
                    paint.color = 0xFFCBCBD2.toInt()
                    line(more, pad, bottom - 9.dp.toPx())
                }
                paint.color = android.graphics.Color.WHITE
                c.drawRect(0f, bottom, w, h, paint)
                paint.style = Paint.Style.STROKE
                paint.strokeWidth = 4.dp.toPx()
                c.drawRoundRect(0f, 0f, w, h, radius, radius, paint)
                paint.style = Paint.Style.FILL
            }
            paint.color = if (focused) android.graphics.Color.BLACK else android.graphics.Color.WHITE
            paint.textSize = 14.sp.toPx()
            line(item.title, pad, h - 13.dp.toPx())
            c.restore()
        }
    }
}

@Composable
private fun TitleLogo(url: String, title: String) {
    var loaded by remember(url) { mutableStateOf(false) }
    Box(Modifier.widthIn(max = 355.dp).height(78.dp), contentAlignment = Alignment.CenterStart) {
        if (!loaded) Text(title, color = Color.White, fontSize = 35.sp, fontWeight = FontWeight.Black,
            maxLines = 2, lineHeight = 38.sp, overflow = TextOverflow.Ellipsis)
        if (url.isNotBlank()) AsyncImage(model = url, contentDescription = title,
            contentScale = ContentScale.Fit, alignment = Alignment.CenterStart,
            onSuccess = { loaded = true }, onError = { loaded = false },
            modifier = Modifier.fillMaxSize())
    }
}

@Composable
fun EpisodeStill(ep: KvEpisode, modifier: Modifier) {
    var fallback by remember(ep.id) { mutableStateOf(false) }
    val url = if (fallback) "https://imgcdn.kim/poster/341/${ep.id}.jpg" else ep.thumbnail
    AsyncImage(model = url, contentDescription = ep.title, contentScale = ContentScale.Crop,
        onError = { fallback = true },
        modifier = modifier.aspectRatio(16f / 9).clip(RoundedCornerShape(7.dp)).background(CardBg))
}

private fun suggestions(rows: List<KvRow>): List<KvTitle> {
    val picks = rows.sortedBy {
        when {
            it.title.contains("Top 10 Movies", true) -> 0
            it.title.startsWith("New on", true) -> 1
            it.title.contains("Trending", true) -> 2
            else -> 3
        }
    }
    return picks.asSequence().flatMap { it.items.asSequence() }
        .filter { it.type == "m" }.distinctBy { it.id }.take(32).toList()
}

@Composable
private fun SearchScreen(state: BrowseState, onBack: () -> Unit, onOpenDetail: (String) -> Unit) {
    var query by rememberSaveable { mutableStateOf("") }
    var target by remember { mutableStateOf<String?>(state.searchTarget) }
    val picks = remember { suggestions(state.home?.rows.orEmpty()) }
    var loading by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val keyboard = LocalSoftwareKeyboardController.current
    val interactions = remember { MutableInteractionSource() }
    val focused by interactions.collectIsFocusedAsState()
    val q = query.trim()
    val results = if (q.isEmpty()) picks else state.searchResults
    val focus = LocalFocusManager.current
    var submit by remember(q) { mutableStateOf(false) }
    // Let the grid attach before moving focus after an IME submission.
    LaunchedEffect(submit, results, failed, loading) {
        if (submit && (results.isNotEmpty() || failed || !loading)) {
            if (results.isNotEmpty() && focused) focus.moveFocus(FocusDirection.Next)
            submit = false
        }
    }
    BackHandler { onBack() }
    LaunchedEffect(q) {
        failed = false
        loading = q.isNotEmpty() && state.searchResults.isEmpty()
        if (q.isEmpty()) return@LaunchedEffect
        delay(250)
        try {
            state.searchResults = KynovueApi.search(q).distinctBy { it.id }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            failed = true
        }
        loading = false
    }
    Column(Modifier.fillMaxSize().padding(horizontal = 44.dp, vertical = 26.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            TvActionButton(label = "Back", icon = Icons.Rounded.ArrowBack, onClick = onBack)
            BasicTextField(
                value = query,
                onValueChange = {
                    if (it.trim() != q) state.searchResults = emptyList()
                    query = it
                },
                interactionSource = interactions,
                singleLine = true,
                textStyle = TextStyle(fontFamily = NetflixSans, color = Color.White, fontSize = 16.sp),
                cursorBrush = SolidColor(Color.White),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = {
                    keyboard?.hide()
                    submit = true
                }),
                modifier = initialFocus(target == "") { target = null }.weight(1f).height(42.dp)
                    .onPreviewKeyEvent { event ->
                        if (event.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                        when (event.key) {
                            Key.DirectionDown -> {
                                keyboard?.hide()
                                submit = true
                                true
                            }
                            Key.DirectionLeft -> focus.moveFocus(FocusDirection.Previous)
                            else -> false
                        }
                    }
                    .background(CardBg, RoundedCornerShape(11.dp))
                    .border(2.dp, if (focused) AccentRed else MutedText, RoundedCornerShape(11.dp)),
                decorationBox = { input ->
                    Row(Modifier.fillMaxSize().padding(horizontal = 14.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        Icon(painterResource(R.drawable.kv_search), null, tint = Color.White, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(10.dp))
                        Box(contentAlignment = Alignment.CenterStart) {
                            if (query.isEmpty()) Text("Search movies or shows", color = MutedText, fontSize = 16.sp)
                            input()
                        }
                    }
                }
            )
        }
        val heading = when {
            q.isEmpty() -> "Popular & new movies"
            loading -> "Searching…"
            failed -> "Search unavailable. Try again in a moment."
            results.isEmpty() -> "No matches for “$q”"
            else -> "Search results"
        }
        Text(heading, color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(top = 24.dp, bottom = 7.dp))
        key(q) {
            LazyVerticalGrid(columns = GridCells.Fixed(4),
                contentPadding = PaddingValues(vertical = 7.dp),
                verticalArrangement = Arrangement.spacedBy(18.dp),
                horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                items(results, key = { it.id }) { item ->
                    TvPosterCard(item, initialFocus(target == item.id) { target = null }) {
                        state.searchTarget = item.id
                        onOpenDetail(item.id)
                    }
                }
            }
        }
    }
}

@Composable
private fun DetailScreen(state: BrowseState, id: String, onRelated: (String) -> Unit, onBack: () -> Unit, onPlay: (String, String) -> Unit) {
    BackHandler { onBack() }
    var detail by remember(id) { mutableStateOf(state.detail) }
    var failed by remember { mutableStateOf(false) }
    var retry by remember { mutableIntStateOf(0) }
    LaunchedEffect(id, retry) {
        if (detail == null) {
            try {
                detail = KynovueApi.getTitleDetail(id)
                state.detail = detail
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                failed = true
            }
        }
    }
    val d = detail
    if (d == null) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            if (failed) TvActionButton("Couldn't load title · Retry", {
                failed = false
                retry++
            }, initialFocus(true))
            else CircularProgressIndicator(color = AccentRed)
        }
        return
    }
    val series = d.type == "t"
    var relatedOpen by remember { mutableStateOf(state.relatedFocus != null) }
    val relatedButton = remember { FocusRequester() }
    val related = remember(d) {
        d.related.ifEmpty {
            state.home?.rows?.firstOrNull { row -> row.items.any { it.id == id } }
                ?.items.orEmpty().filter { it.id != id }
        }
    }
    fun closeRelated() {
        state.relatedFocus = null
        relatedOpen = false
        relatedButton.requestFocus()
    }
    BackHandler(relatedOpen) { closeRelated() }
    val first = d.seasons.find { it.number == "1" } ?: d.seasons.firstOrNull()
    var season by remember { mutableStateOf(d.seasons.find { it.id == state.seasonId } ?: first) }
    val selected = season
    var restoreEpisode by remember { mutableStateOf(state.episodeId.takeUnless { relatedOpen }) }
    val restorePlay = remember { restoreEpisode == null && !relatedOpen }
    var expanded by remember { mutableStateOf(false) }
    val menuFocus = remember { FocusRequester() }
    val cache = remember {
        mutableMapOf<String?, List<KvEpisode>>().apply {
            if (d.episodes.isNotEmpty()) put(first?.id, d.episodes)
        }
    }
    var episodes by remember(selected, retry) { mutableStateOf(cache[selected?.id]) }
    LaunchedEffect(selected, retry) {
        if (!series || episodes != null) return@LaunchedEffect
        val loaded = try {
            if (selected == null) emptyList() else KynovueApi.getEpisodes(selected.id, id)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            emptyList()
        }
        if (loaded.isNotEmpty()) cache[selected?.id] = loaded
        episodes = loaded
    }
    val entries = episodes.orEmpty()
    val seasonLabel = selected?.let { "Season ${it.number}" } ?: "Episodes"
    fun playEpisode(ep: KvEpisode) {
        state.episodeId = ep.id
        state.playlist = entries
        onPlay(ep.id, "${d.title}  •  ${selected?.let { "S${it.number} " }.orEmpty()}E${ep.ep}  ${ep.title}")
    }
    Box(Modifier.fillMaxSize()) {
        AsyncImage(d.backdrop, null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(
            listOf(BgCanvas, Color(0xBB09090B), Color(0x2209090B)))))
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(
            listOf(Color.Transparent, Color(0xEA09090B)))))
        Row(Modifier.fillMaxSize().padding(horizontal = 40.dp, vertical = 30.dp),
            horizontalArrangement = Arrangement.spacedBy(32.dp)) {
            Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.Center) {
                TvActionButton("Back", onBack, icon = Icons.Rounded.ArrowBack)
                Spacer(Modifier.weight(1f))
                Text(if (series) "K Y N O V U E   /   SERIES" else "K Y N O V U E   /   FILM",
                    color = Color(0xFFFF5059), fontWeight = FontWeight.Bold, fontSize = 13.sp)
                Spacer(Modifier.height(8.dp))
                TitleLogo(d.logo, d.title)
                Spacer(Modifier.height(10.dp))
                Text(listOf(d.match, d.year, d.ua, d.runtime, d.genre).filter { it.isNotBlank() }.joinToString("  •  "),
                    color = Color(0xFFDADAE1), fontSize = 14.sp, maxLines = 2, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.widthIn(max = 540.dp))
                Spacer(Modifier.height(14.dp))
                Text(d.desc, color = Color.White, fontSize = 16.sp, lineHeight = 22.sp,
                    modifier = Modifier.widthIn(max = 530.dp), maxLines = if (series || relatedOpen) 4 else 5,
                    overflow = TextOverflow.Ellipsis)
                if (d.cast.isNotBlank()) {
                    Spacer(Modifier.height(12.dp))
                    Text("Starring  " + d.cast.split(",").take(3).joinToString(", ") { it.trim() },
                        color = Color(0xFFC4C4CC), fontSize = 14.sp, maxLines = 2,
                        modifier = Modifier.widthIn(max = 520.dp), overflow = TextOverflow.Ellipsis)
                }
                Spacer(Modifier.height(24.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(14.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    if (!series) {
                        TvActionButton("Play", { onPlay(d.id, d.title) }, initialFocus(restorePlay),
                            primary = true, icon = Icons.Rounded.PlayArrow)
                    } else if (entries.isNotEmpty()) {
                        TvActionButton("Play episode ${entries.first().ep}", {
                            playEpisode(entries.first())
                        }, initialFocus(restorePlay && state.seasonId == null).focusProperties {
                            if (related.isNotEmpty()) right = relatedButton
                            else if (d.seasons.isNotEmpty()) right = menuFocus
                        }, primary = true, icon = Icons.Rounded.PlayArrow)
                    }
                    if (related.isNotEmpty()) {
                        TvActionButton("More Like This", { relatedOpen = true },
                            Modifier.focusRequester(relatedButton).focusProperties {
                                if (series && !relatedOpen && d.seasons.isNotEmpty()) right = menuFocus
                            })
                    }
                }
                Spacer(Modifier.weight(1f))
            }
            if (relatedOpen && related.isNotEmpty()) {
                val start = remember { related.indexOfFirst { it.id == state.relatedFocus }.coerceAtLeast(0) }
                var restoreRelated by remember { mutableStateOf(true) }
                Column(Modifier.width(450.dp).fillMaxHeight().enterPanel().glassPanel().padding(18.dp)
                    .onPreviewKeyEvent {
                        if (it.key != Key.DirectionLeft || it.type != KeyEventType.KeyDown) false
                        else { closeRelated(); true }
                    }) {
                    Text("More Like This", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 22.sp)
                    Spacer(Modifier.height(14.dp))
                    LazyColumn(state = rememberLazyListState(start), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                        items(related, key = { it.id }) { item ->
                            val source = remember { MutableInteractionSource() }
                            val active by source.collectIsFocusedAsState()
                            val ink = if (active) Color.Black else Color.White
                            Row(initialFocus(related[start].id == item.id && restoreRelated) { restoreRelated = false }
                                .fillMaxWidth().background(if (active) Color.White else Color(0x24FFFFFF), RoundedCornerShape(12.dp))
                                .clickable(interactionSource = source, indication = null) { onRelated(item.id) }.padding(9.dp),
                                verticalAlignment = Alignment.CenterVertically) {
                                AsyncImage(item.poster, null, contentScale = ContentScale.Crop,
                                    modifier = Modifier.width(116.dp).height(65.dp).clip(RoundedCornerShape(7.dp)))
                                Spacer(Modifier.width(12.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(item.title, color = ink, fontSize = 16.sp, fontWeight = FontWeight.Bold,
                                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(listOf(item.year, item.ua, item.runtime).filter { it.isNotBlank() }.joinToString("   "),
                                        color = ink.copy(alpha = .84f), fontSize = 13.sp, maxLines = 1)
                                    if (item.desc.isNotBlank()) Text(item.desc, color = ink.copy(alpha = .8f),
                                        fontSize = 12.sp, lineHeight = 15.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }
                }
            } else if (series) {
                Column(Modifier.width(414.dp).fillMaxHeight()
                    .enterPanel().glassPanel().padding(18.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box {
                            if (selected == null) Text("Episodes", color = Color.White, fontSize = 18.sp)
                            else TvActionButton(seasonLabel, { expanded = true },
                                Modifier.focusRequester(menuFocus), icon = Icons.Rounded.ArrowDropDown)
                            DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false },
                                modifier = Modifier.width(224.dp).heightIn(max = 300.dp),
                                containerColor = Color(0xFF24242A)) {
                                d.seasons.forEach { option ->
                                    val source = remember { MutableInteractionSource() }
                                    val focused by source.collectIsFocusedAsState()
                                    DropdownMenuItem(
                                        text = { Text("Season ${option.number}", fontSize = 16.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = if (focused) Color.Black else Color.White) },
                                        trailingIcon = { Text(if (option == selected) "✓" else option.epCount.takeIf { it.isNotBlank() }?.let { "$it ep" }.orEmpty(),
                                            color = if (focused) Color.Black else Color.White) },
                                        interactionSource = source,
                                        modifier = initialFocus(option == selected)
                                            .background(if (focused) Color.White else Color.Transparent),
                                        onClick = {
                                            state.seasonId = option.id
                                            state.episodeId = null
                                            season = option
                                            expanded = false
                                            menuFocus.requestFocus()
                                        }
                                    )
                                }
                            }
                        }
                        Spacer(Modifier.weight(1f))
                        Text(when (entries.size) { 0 -> ""; 1 -> "1 episode"; else -> "${entries.size} episodes" },
                            color = Color(0xFFDADAE1), fontSize = 14.sp)
                    }
                    Spacer(Modifier.height(14.dp))
                    when {
                        episodes == null -> CircularProgressIndicator(color = AccentRed)
                        entries.isEmpty() -> TvActionButton("No episodes · Retry", { retry++ }, initialFocus(true))
                        else -> key(selected?.id) {
                            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                items(entries, key = { it.id }) { ep ->
                                    EpisodeCard(ep, initialFocus(restoreEpisode == ep.id) { restoreEpisode = null }) { playEpisode(ep) }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun EpisodeCard(ep: KvEpisode, modifier: Modifier, onClick: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    val focused by source.collectIsFocusedAsState()
    Row(modifier.fillMaxWidth()
        .background(if (focused) Color.White else Color(0xFF222227), RoundedCornerShape(12.dp))
        .clickable(interactionSource = source, indication = null, onClick = onClick)
        .padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
        EpisodeStill(ep, Modifier.width(105.dp))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("${ep.ep}.  ${ep.title}", color = if (focused) Color.Black else Color.White,
                    fontWeight = FontWeight.Bold, fontSize = 15.sp, maxLines = 1,
                    overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(end = 8.dp))
                Text(ep.runtime, color = if (focused) Color.DarkGray else MutedText, fontSize = 13.sp)
            }
            if (ep.desc.isNotBlank()) {
                Spacer(Modifier.height(6.dp))
                Text(ep.desc, color = if (focused) Color.DarkGray else Color(0xFFCCCCD4),
                    fontSize = 13.sp, lineHeight = 17.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}
