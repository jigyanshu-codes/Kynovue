package bond.kynovue.plus

import android.os.Bundle
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import org.json.JSONObject
import kotlinx.coroutines.withContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Bookmark
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Explore
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.Coil
import coil.ImageLoader
import coil.compose.AsyncImage
import coil.decode.SvgDecoder
import android.content.Intent
import coil.memory.MemoryCache
import coil.request.ImageRequest
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private val BgObsidian = Color(0xFF000000)
private val SurfaceCard = Color(0xFF111114)
private val SurfaceElevated = Color(0xFF1B1B20)
private val AccentRed = Color(0xFFE50914)
private val TextPrimary = Color(0xFFFFFFFF)
private val TextSecondary = Color(0xFFB8B8C0)
private val TextMuted = Color(0xFF8C8C96)
private val Hairline = Color(0x1FFFFFFF)

private enum class NavTab(val label: String, val icon: ImageVector) {
    HOME("Home", Icons.Default.Home),
    EXPLORE("Explore", Icons.Default.Explore),
    NEW("New", Icons.Default.Star),
    MY_LIST("My List", Icons.Default.Bookmark),
    SETTINGS("Settings", Icons.Default.Settings)
}

private val GENRES = listOf(
    "Action", "Comedy", "Drama", "Horror", "Sci-Fi",
    "Thriller", "Animation", "Romance", "Crime", "Mystery",
    "Adventure", "Fantasy"
)

class MainActivity : ComponentActivity() {
    private var route by mutableStateOf("")
    private fun navigate(source:Intent) {
        val uri=source.data
        route=when {
            source.action==Intent.ACTION_VIEW && uri?.scheme=="https" && uri.host=="kynovue.bond" &&
                uri.encodedPath?.matches(Regex("/title/(tmdb-[mt]-)?[1-9][0-9]{0,17}"))==true -> uri.lastPathSegment.orEmpty()
            source.action?.startsWith("bond.kynovue.plus.")==true -> source.action.orEmpty().substringAfterLast('.')
                .takeIf {it in listOf("explore","new","list","settings")}.orEmpty()
            else -> ""
        }
    }
    override fun onNewIntent(intent:Intent) {
        super.onNewIntent(intent)
        navigate(intent)
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        navigate(intent)
        KynovueApi.initialize(applicationContext)
        // Share KynovueApi's pooled OkHttpClient with Coil + fast memory cache + SVG decoder
        Coil.setImageLoader(
            ImageLoader.Builder(this)
                .okHttpClient(KynovueApi.client)
                .memoryCache {
                    MemoryCache.Builder(this)
                        .maxSizePercent(0.25)
                        .build()
                }
                .diskCachePolicy(coil.request.CachePolicy.DISABLED)
                .components { add(SvgDecoder.Factory()) }
                .crossfade(false)
                .build()
        )
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.parseColor("#09090B"))
        )
        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    background = BgObsidian,
                    surface = SurfaceCard,
                    primary = AccentRed,
                    onBackground = TextPrimary,
                    onSurface = TextPrimary
                )
            ) {
                Surface(modifier = Modifier.fillMaxSize(), color = BgObsidian) {
                    KynovuePlusApp(route) { route="" }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun KynovuePlusApp(route:String, consumed:()->Unit) {
    val context = LocalContext.current
    val store = remember(Account.id) { LocalStore(context, Account.id) }
    val scope = rememberCoroutineScope()

    var currentTab by remember { mutableStateOf(NavTab.HOME) }
    var home by remember {
        mutableStateOf(
            store.getCachedHomeJson()?.let { raw ->
                runCatching { KynovueApi.parseHomeJson(raw) }.getOrNull()
            }
        )
    }
    var homeLoading by remember { mutableStateOf(home == null) }
    var homeError by remember { mutableStateOf<String?>(null) }

    var myList by remember(store) { mutableStateOf(store.getMyList()) }
    var history by remember(store) { mutableStateOf(store.getHistory()) }
    var audioPref by remember(store) { mutableStateOf(store.getAudioPref()) }

    var activeTitle by remember { mutableStateOf<KvTitle?>(null) }
    var playRequest by remember { mutableStateOf<PlayRequest?>(null) }

    LaunchedEffect(route) {
        if(route.isEmpty()) return@LaunchedEffect
        if(playRequest==null && !Account.login) {
            activeTitle=null
            when(route) {
                "explore" -> currentTab=NavTab.EXPLORE
                "new" -> currentTab=NavTab.NEW
                "list" -> currentTab=NavTab.MY_LIST
                "settings" -> currentTab=NavTab.SETTINGS
                else -> activeTitle=KvTitle(route,"",poster=KynovueApi.BASE_URL+"/cover/"+route+".jpg")
            }
        }
        consumed()
    }
    fun loadHome() {
        scope.launch {
            if (home == null) homeLoading = true
            homeError = null
            runCatching { KynovueApi.getHome(store) }
                .onSuccess { home = it }
                .onFailure { if (home == null) homeError = "Check your connection and try again." }
            homeLoading = false
        }
    }

    LaunchedEffect(Unit) {
        loadHome()
    }

    LaunchedEffect(Unit) {
        runCatching { fetch("/api/auth/me") }.onSuccess { Account.load(it.optJSONObject("user")) }
    }
    LaunchedEffect(Account.id) {
        val user=Account.user ?: return@LaunchedEffect
        myList=user.titles("myList")
        store.saveMyList(myList)
        val remote=user.optJSONArray("watchHistory").objects()
        withContext(Dispatchers.IO) {
            for (h in remote.asReversed()) {
                val key=h.optString("id")
                if(key.isNotBlank() && history.none { it.parentId==key && it.updatedAt>=h.optLong("updatedAt") })
                    store.saveProgress(WatchProgress(key,h.optString("playId",key),h.optString("title"),h.optString("subtitle"),
                        KynovueApi.absoluteUrl(h.optString("backdrop").ifBlank {h.optString("poster")}),h.optString("type"),
                        (h.optDouble("position",0.0)*1000).toLong(),(h.optDouble("duration",0.0)*1000).toLong(),h.optLong("updatedAt")))
            }
        }
        history=store.getHistory()
        Account.refresh()
    }
    fun toggle(title:KvTitle) {
        if (Account.user==null) {
            myList=store.toggleMyList(title)
            return
        }
        val owner=Account.id
        val remove=myList.any {it.id==title.id}
        scope.launch {
            val item=JSONObject().put("id",title.id).put("title",title.title).put("type",title.type)
                .put("poster",title.poster).put("backdrop",title.backdrop).put("year",title.year)
            runCatching { send("/api/user/mylist",JSONObject().put("item",item).put("action",if(remove) "remove" else "add")) }
                .onSuccess { if(Account.id==owner) { myList=it.titles("myList");store.saveMyList(myList) } }
                .onFailure { context.message("Couldn’t sync your list") }
        }
    }
    BackHandler(activeTitle==null && playRequest==null && currentTab!=NavTab.HOME) {currentTab=NavTab.HOME}
    // Active full-screen landscape player
    playRequest?.let { req ->
        PlayerScreen(
            request = req,
            store = store,
            onBack = {
                playRequest = null
                history = store.getHistory()
                scope.launch {
                    delay(200)
                    val latest=store.getHistory()
                    history=latest
                    latest.firstOrNull {it.playId==req.playId}?.let {syncHistory(it)}
                }
            }
        )
        return
    }

    Scaffold(
        containerColor = BgObsidian,
        bottomBar = {
            NavigationBar(
                containerColor = Color(0xF209090B),
                tonalElevation = 0.dp
            ) {
                NavTab.entries.forEach { tab ->
                    val selected = currentTab == tab
                    NavigationBarItem(
                        selected = selected,
                        onClick = { currentTab = tab },
                        icon = {
                            Icon(
                                imageVector = tab.icon,
                                contentDescription = tab.label,
                                modifier = Modifier.size(22.dp)
                            )
                        },
                        label = {
                            Text(
                                text = tab.label,
                                fontSize = 11.sp,
                                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal
                            )
                        },
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = AccentRed,
                            selectedTextColor = TextPrimary,
                            unselectedIconColor = TextMuted,
                            unselectedTextColor = TextMuted,
                            indicatorColor = Color(0x22E50914)
                        )
                    )
                }
            }
        }
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(bottom = padding.calculateBottomPadding())
        ) {
            when (currentTab) {
                NavTab.HOME -> HomeScreen(
                    home = home,
                    loading = homeLoading,
                    error = homeError,
                    history = history,
                    myList = myList,
                    onRetry = ::loadHome,
                    onSelectTitle = { activeTitle = it },
                    onToggleMyList = ::toggle,
                    onPlay = { t ->
                        if (t.type == "t") {
                            // Series: open detail sheet so user gets Episode 1 / season picker cleanly
                            activeTitle = t
                        } else {
                            playRequest = PlayRequest(
                                parentId = t.id,
                                playId = t.id,
                                title = t.title,
                                backdrop = t.backdrop,
                                type = t.type
                            )
                        }
                    },
                    onResumeHistory = { h ->
                        playRequest = PlayRequest(
                            parentId = h.parentId,
                            playId = h.playId,
                            title = h.title,
                            subtitle = h.subtitle,
                            backdrop = h.backdrop,
                            type = h.type
                        )
                    },
                    onOpenSearch = { currentTab = NavTab.EXPLORE }
                )

                NavTab.NEW -> NewScreen({activeTitle=it},{playRequest=it})
                NavTab.EXPLORE -> ExploreScreen(
                    pool=home?.rows.orEmpty().flatMap {it.items},
                    onSelectTitle = { activeTitle = it }
                )

                NavTab.MY_LIST -> MyListScreen(
                    store=store,
                    myList = myList,
                    history = history,
                    onSelectTitle = { activeTitle = it },
                    onResumeHistory = { h ->
                        playRequest = PlayRequest(
                            parentId = h.parentId,
                            playId = h.playId,
                            title = h.title,
                            subtitle = h.subtitle,
                            backdrop = h.backdrop,
                            type = h.type
                        )
                    }
                )

                NavTab.SETTINGS -> SettingsScreen(
                    audioPref = audioPref,
                    onAudioPrefChange = {
                        audioPref = it
                        store.setAudioPref(it)
                    },
                    onClearHistory = {
                        store.clearHistory()
                        history = emptyList()
                    }
                )
            }
        }
    }

    // Detail Bottom Sheet
    activeTitle?.let { preview ->
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { activeTitle = null },
            sheetState = sheetState,
            containerColor = SurfaceCard,
            dragHandle = {
                Box(
                    modifier = Modifier
                        .padding(top = 10.dp, bottom = 6.dp)
                        .width(36.dp)
                        .height(4.dp)
                        .clip(RoundedCornerShape(2.dp))
                        .background(Color(0x44FFFFFF))
                )
            }
        ) {
            TitleDetailSheet(
                preview = preview,
                store = store,
                isInMyList = myList.any { it.id == preview.id },
                onToggleMyList = ::toggle,
                onSelectSimilar = { activeTitle = it },
                onPlay = { req ->
                    playRequest = req
                },
                onClose = { activeTitle = null }
            )
        }
    }
    if(Account.login) LoginDialog()
}

@Composable
private fun BrandWordmark(modifier: Modifier = Modifier) {
    Row(modifier = modifier, verticalAlignment = Alignment.CenterVertically) {
        Text(
            text = "K",
            color = AccentRed,
            fontSize = 24.sp,
            fontWeight = FontWeight.Black
        )
        Spacer(Modifier.width(4.dp))
        Text(
            text = "KYNOVUE",
            color = TextPrimary,
            fontSize = 18.sp,
            fontWeight = FontWeight.ExtraBold,
            letterSpacing = 1.sp
        )
        Text(
            text = "+",
            color = AccentRed,
            fontSize = 20.sp,
            fontWeight = FontWeight.Black
        )
    }
}

@Composable
private fun HomeScreen(
    home: KvHome?,
    loading: Boolean,
    error: String?,
    history: List<WatchProgress>,
    myList: List<KvTitle>,
    onRetry: () -> Unit,
    onSelectTitle: (KvTitle) -> Unit,
    onToggleMyList: (KvTitle) -> Unit,
    onPlay: (KvTitle) -> Unit,
    onResumeHistory: (WatchProgress) -> Unit,
    onOpenSearch: () -> Unit
) {
    if (loading && home == null) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                CircularProgressIndicator(color = AccentRed, strokeWidth = 3.dp)
                Spacer(Modifier.height(14.dp))
                BrandWordmark()
            }
        }
        return
    }

    if (error != null && home == null) {
        Box(modifier = Modifier.fillMaxSize().padding(32.dp), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                BrandWordmark()
                Spacer(Modifier.height(16.dp))
                Text("Could not load catalog", color = TextPrimary, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.height(6.dp))
                Text(error, color = TextSecondary, fontSize = 13.sp)
                Spacer(Modifier.height(18.dp))
                Button(
                    onClick = onRetry,
                    colors = ButtonDefaults.buttonColors(containerColor = AccentRed)
                ) {
                    Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Retry", color = Color.White, fontWeight = FontWeight.SemiBold)
                }
            }
        }
        return
    }

    val features=remember(home) {
            (listOfNotNull(home?.featured)+home?.rows.orEmpty().filter {it.title.contains("Top 10",true)}.flatMap {it.items})
                .distinctBy {it.id}.take(6)
        }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 24.dp)
    ) {
        // Featured Hero Banner
        if(features.isNotEmpty()) {
            item(key="spotlight") {
                val pager=androidx.compose.foundation.pager.rememberPagerState { features.size }
                androidx.compose.foundation.pager.HorizontalPager(state=pager) { page ->
                    val hero=features.getOrNull(page) ?: return@HorizontalPager
                    var logo by remember(hero.id) {mutableStateOf("")}
                    var logoReady by remember(hero.id) {mutableStateOf(false)}
                    LaunchedEffect(hero.id) {
                        delay(250)
                        val path=android.net.Uri.parse("/api/artwork").buildUpon().appendQueryParameter("id",hero.id)
                            .appendQueryParameter("title",hero.title).appendQueryParameter("year",hero.year).appendQueryParameter("type",hero.type).build()
                        logo=runCatching {fetch(path.toString()).optString("logo")}.getOrDefault("")
                    }
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(470.dp)
                        .clickable { onSelectTitle(hero) }
                ) {
                    KvImage(
                        url = hero.backdrop.ifBlank { hero.poster },
                        contentDescription = hero.title,
                        modifier = Modifier.fillMaxSize()
                    )

                    // Top gradient & app bar
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(110.dp)
                            .align(Alignment.TopCenter)
                            .background(Brush.verticalGradient(listOf(Color(0xD909090B), Color.Transparent)))
                    )
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .statusBarsPadding()
                            .padding(horizontal = 16.dp, vertical = 12.dp)
                            .align(Alignment.TopCenter),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        BrandWordmark()
                        IconButton(
                            onClick = onOpenSearch,
                            modifier = Modifier
                                .size(40.dp)
                                .clip(CircleShape)
                                .background(Color(0x6609090B))
                        ) {
                            Icon(Icons.Default.Search, contentDescription = "Search", tint = TextPrimary)
                        }
                    }

                    // Bottom fade + CTA overlay
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(250.dp)
                            .align(Alignment.BottomCenter)
                            .background(
                                Brush.verticalGradient(
                                    listOf(Color.Transparent, Color(0xCC09090B), BgObsidian)
                                )
                            )
                    )
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .align(Alignment.BottomCenter)
                            .padding(horizontal = 20.dp, vertical = 18.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Box(Modifier.fillMaxWidth().height(84.dp),contentAlignment=Alignment.Center) {
                            if(logo.startsWith("https://")) {
                                val ctx=LocalContext.current
                                val model=remember(logo) {
                                    ImageRequest.Builder(ctx).data(logo).size(840,320).crossfade(false).build()
                                }
                                AsyncImage(model=model,contentDescription=hero.title,
                                    modifier=Modifier.width(238.dp).height(82.dp),
                                    contentScale=ContentScale.Fit,onSuccess={logoReady=true})
                            }
                            if(!logoReady) Text(hero.title,color=TextPrimary,fontSize=28.sp,fontWeight=FontWeight.Black,
                                maxLines=2,overflow=TextOverflow.Ellipsis)
                        }
                        Spacer(Modifier.height(6.dp))
                        val meta = listOfNotNull(
                            hero.rating.takeIf { it.isNotBlank() }?.let { "★ $it" },
                            hero.year.takeIf { it.isNotBlank() },
                            hero.runtime.takeIf { it.isNotBlank() },
                            hero.ua.takeIf { it.isNotBlank() }
                        ).joinToString("  •  ")
                        if (meta.isNotBlank()) {
                            Text(text = meta, color = TextSecondary, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                        }
                        Spacer(Modifier.height(14.dp))
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Button(
                                onClick = { onPlay(hero) },
                                colors = ButtonDefaults.buttonColors(containerColor = Color.White),
                                shape = RoundedCornerShape(8.dp),
                                contentPadding = PaddingValues(horizontal = 22.dp, vertical = 10.dp)
                            ) {
                                Icon(Icons.Default.PlayArrow, contentDescription = null, tint = Color.Black, modifier = Modifier.size(20.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Play", color = Color.Black, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            }
                            val saved = myList.any { it.id == hero.id }
                            OutlinedButton(
                                onClick = { onToggleMyList(hero) },
                                shape = RoundedCornerShape(8.dp),
                                border = ButtonDefaults.outlinedButtonBorder(enabled = true),
                                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp)
                            ) {
                                Icon(
                                    if (saved) Icons.Default.Check else Icons.Default.Add,
                                    contentDescription = null,
                                    tint = TextPrimary,
                                    modifier = Modifier.size(18.dp)
                                )
                                Spacer(Modifier.width(6.dp))
                                Text(if (saved) "Saved" else "My List", color = TextPrimary, fontSize = 14.sp)
                            }
                            IconButton(
                                onClick = { onSelectTitle(hero) },
                                modifier = Modifier
                                    .size(42.dp)
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(Color(0x28FFFFFF))
                            ) {
                                Icon(Icons.Default.Info, contentDescription = "Info", tint = TextPrimary)
                            }
                        }
                    }
                }
            }

                if(features.size>1) Row(Modifier.fillMaxWidth().padding(vertical=5.dp),horizontalArrangement=Arrangement.Center) {
                    repeat(features.size) { index ->
                        Box(Modifier.padding(horizontal=3.dp).size(if(index==pager.currentPage) 18.dp else 5.dp,5.dp)
                            .clip(CircleShape).background(if(index==pager.currentPage) AccentRed else Color.DarkGray))
                    }
                }
            }
        }
        // Continue Watching Row
        if (history.isNotEmpty()) {
            item {
                Column(modifier = Modifier.padding(top = 12.dp)) {
                    SectionHeader("Continue Watching")
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        items(history, key = { it.parentId }) { h ->
                            Column(
                                modifier = Modifier
                                    .width(190.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(SurfaceCard)
                                    .clickable { onResumeHistory(h) }
                            ) {
                                Box(modifier = Modifier.fillMaxWidth().height(106.dp)) {
                                    KvImage(url = h.backdrop, contentDescription = h.title, modifier = Modifier.fillMaxSize())
                                    Box(
                                        modifier = Modifier
                                            .size(36.dp)
                                            .align(Alignment.Center)
                                            .clip(CircleShape)
                                            .background(Color(0xAA09090B)),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Icon(Icons.Default.PlayArrow, contentDescription = null, tint = Color.White, modifier = Modifier.size(22.dp))
                                    }
                                    // Progress bar
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .height(3.dp)
                                            .align(Alignment.BottomStart)
                                            .background(Color(0x44FFFFFF))
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .fillMaxWidth(h.fraction.coerceIn(0.05f, 1f))
                                                .fillMaxHeight()
                                                .background(AccentRed)
                                        )
                                    }
                                }
                                Column(modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp)) {
                                    Text(h.title, color = TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(
                                        text = h.subtitle.ifBlank { fmtTime(h.positionMs) },
                                        color = TextMuted,
                                        fontSize = 11.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // Catalog Rows
        val rows=home?.rows.orEmpty().filterNot { it.title.startsWith("Continue Watching",true) }
        val known=(history.map {it.parentId}+myList.map {it.id}).toSet()
        val picks=rows.sortedByDescending { row->row.items.count { it.id in known } }
            .filter {row->row.items.any {it.id in known}}.flatMap {it.items}.filter { it.id !in known }.distinctBy {it.id}.take(16)
        val shelves=if(picks.isEmpty()) rows else listOf(KvRow("Picked for You",picks))+rows
        shelves.forEachIndexed { index,row ->
            item(key = "$index:"+row.title) {
                val isTop10 = row.title.contains("Top 10", ignoreCase = true)
                Column(modifier = Modifier.padding(top = 20.dp)) {
                    SectionHeader(row.title)
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        itemsIndexed(row.items, key = { idx, it -> "${row.title}-${it.id}-$idx" }) { idx, item ->
                            if (isTop10 && idx < 10) {
                                Top10Card(rank = idx + 1, item = item, onClick = { onSelectTitle(item) })
                            } else {
                                LandscapeCard(item = item, onClick = { onSelectTitle(item) })
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ExploreScreen(
    pool:List<KvTitle>,
    onSelectTitle: (KvTitle) -> Unit
) {
    var query by remember { mutableStateOf("") }
    var mediaType by remember { mutableStateOf("all") }
    var selectedGenre by remember { mutableStateOf("Trending") }
    var results by remember { mutableStateOf<List<KvTitle>>(emptyList()) }
    var loading by remember { mutableStateOf(false) }
    var hasSearched by remember { mutableStateOf(false) }

    var groups by remember {mutableStateOf(emptyList<Pair<String,String>>())}
    var group by remember {mutableStateOf("genre")}
    LaunchedEffect(Unit) { groups=runCatching { facets() }.getOrDefault(emptyList()) }
    LaunchedEffect(query, mediaType, selectedGenre,group) {
        if (query.isNotBlank()) {
            // No local preview flash — show spinner cleanly and display final deduplicated results once.
            loading = true
            hasSearched = false
            delay(400)
            val remote = runCatching { KynovueApi.search(query) }.getOrDefault(emptyList())
            ensureActive()
            results = remote.ifEmpty {fuzzy(query,pool)}
            hasSearched = true
            loading = false
        } else {
            hasSearched = false
            loading = true
            val found=runCatching {
                when {
                    selectedGenre=="Trending" -> fetch("/api/trending").titles("items")
                    selectedGenre.startsWith("/") -> category(selectedGenre)
                    else -> KynovueApi.getGenre(selectedGenre,mediaType)
                }
            }.getOrDefault(emptyList())
            ensureActive()
            results=found.filter { mediaType=="all" || it.type==(if(mediaType=="movie") "m" else "t") }.distinctBy {it.id}
            loading = false
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding()
            .padding(horizontal = 16.dp)
    ) {
        Spacer(Modifier.height(10.dp))
        Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.SpaceBetween) {
            Text("Explore", color = TextPrimary, fontSize = 24.sp, fontWeight = FontWeight.Bold)
            TextButton(enabled=results.isNotEmpty(),onClick={results.randomOrNull()?.let(onSelectTitle)}) {
                Text("Pick for me",color=if(results.isEmpty()) TextMuted else Color(0xffff737a))
            }
        }
        Spacer(Modifier.height(12.dp))

        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("Search movies, series...", color = TextMuted) },
            leadingIcon = { Icon(Icons.Default.Search, contentDescription = null, tint = TextSecondary) },
            trailingIcon = {
                if (query.isNotBlank()) {
                    IconButton(onClick = { query = "" }) {
                        Icon(Icons.Default.Close, contentDescription = "Clear", tint = TextSecondary)
                    }
                }
            },
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedContainerColor = SurfaceElevated,
                unfocusedContainerColor = SurfaceCard,
                focusedBorderColor = AccentRed,
                unfocusedBorderColor = Hairline,
                focusedTextColor = TextPrimary,
                unfocusedTextColor = TextPrimary
            ),
            modifier = Modifier.fillMaxWidth()
        )

        if (query.isBlank()) {
            Spacer(Modifier.height(12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected=mediaType=="all",onClick={mediaType="all"},label={Text("All")},
                    colors=FilterChipDefaults.filterChipColors(selectedContainerColor=AccentRed,selectedLabelColor=Color.White,containerColor=SurfaceCard,labelColor=TextSecondary))
                FilterChip(
                    selected = mediaType == "movie",
                    onClick = { mediaType = "movie" },
                    label = { Text("Movies") },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = AccentRed,
                        selectedLabelColor = Color.White,
                        containerColor = SurfaceCard,
                        labelColor = TextSecondary
                    )
                )
                FilterChip(
                    selected = mediaType == "series",
                    onClick = { mediaType = "series" },
                    label = { Text("Shows") },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = AccentRed,
                        selectedLabelColor = Color.White,
                        containerColor = SurfaceCard,
                        labelColor = TextSecondary
                    )
                )
            }
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement=Arrangement.spacedBy(15.dp)) {
                for ((key,label) in listOf("genre" to "Genres","language" to "Audio","collection" to "Collections")) {
                    Text(label,color=if(group==key) Color.White else TextMuted,fontWeight=FontWeight.Bold,
                        modifier=Modifier.clickable {group=key;selectedGenre=groups.firstOrNull {it.first.startsWith("/$key/")}?.first?:"Trending"}.padding(vertical=10.dp))
                }
            }
            key(group) { LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val choices=groups.filter {it.first.startsWith("/$group/")}.ifEmpty {
                    if(group=="genre") GENRES.map {it to it} else emptyList()
                }
                items(listOf("Trending" to "Trending")+choices) { (path,g) ->
                    val sel = selectedGenre == path
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(20.dp))
                            .background(if (sel) Color.White else SurfaceCard)
                            .border(1.dp, if (sel) Color.White else Hairline, RoundedCornerShape(20.dp))
                            .clickable { selectedGenre = path }
                            .padding(horizontal = 14.dp, vertical = 7.dp)
                    ) {
                        Text(
                            text = g,
                            color = if (sel) Color.Black else TextSecondary,
                            fontSize = 13.sp,
                            fontWeight = if (sel) FontWeight.SemiBold else FontWeight.Normal
                        )
                    }
                }
            } }
        }

        Spacer(Modifier.height(14.dp))

        if (loading) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = AccentRed, strokeWidth = 3.dp)
            }
        } else if (results.isEmpty() && (query.isBlank() || hasSearched)) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(
                    text = if (query.isNotBlank()) "No results for \"$query\"" else "No titles found",
                    color = TextMuted,
                    fontSize = 14.sp
                )
            }
        } else {
            LazyVerticalGrid(
                columns = GridCells.Fixed(2),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
                contentPadding = PaddingValues(bottom = 24.dp),
                modifier = Modifier.fillMaxSize()
            ) {
                items(results, key = { it.id }) { item ->
                    GridCard(item = item, onClick = { onSelectTitle(item) })
                }
            }
        }
    }
}

@Composable
private fun MyListScreen(
    store:LocalStore,
    myList: List<KvTitle>,
    history: List<WatchProgress>,
    onSelectTitle: (KvTitle) -> Unit,
    onResumeHistory: (WatchProgress) -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding()
            .padding(horizontal = 16.dp)
    ) {
        Spacer(Modifier.height(10.dp))
        Text("My List", color = TextPrimary, fontSize = 24.sp, fontWeight = FontWeight.Bold)
        val year=java.util.Calendar.getInstance().get(java.util.Calendar.YEAR)
        val seconds=remember(store) { store.marker("recap_"+year) }
        Row(Modifier.fillMaxWidth().padding(top=12.dp).clip(RoundedCornerShape(14.dp))
            .background(Brush.horizontalGradient(listOf(Color(0xff471824),SurfaceCard))).padding(16.dp),
            horizontalArrangement=Arrangement.SpaceBetween) {
            Text("$year  /  On this phone",fontWeight=FontWeight.SemiBold,color=TextSecondary)
            Text("${seconds/3600}h ${seconds/60%60}m watched",fontWeight=FontWeight.Bold)
        }
        Spacer(Modifier.height(14.dp))

        if (myList.isEmpty() && history.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("Titles you save and watch will appear here.", color = TextMuted, fontSize = 14.sp)
            }
            return@Column
        }

        LazyColumn(
            verticalArrangement = Arrangement.spacedBy(16.dp),
            contentPadding = PaddingValues(bottom = 24.dp)
        ) {
            if (myList.isNotEmpty()) {
                item {
                    SectionHeader("Saved (${myList.size})", padded = false)
                    val rows = myList.chunked(2)
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        rows.forEach { pair ->
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                pair.forEach { item ->
                                    Box(modifier = Modifier.weight(1f)) {
                                        GridCard(item = item, onClick = { onSelectTitle(item) })
                                    }
                                }
                                if (pair.size == 1) Spacer(Modifier.weight(1f))
                            }
                        }
                    }
                }
            }

            if (history.isNotEmpty()) {
                item {
                    SectionHeader("Watch History", padded = false)
                }
                items(history, key = { it.parentId }) { h ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(SurfaceCard)
                            .clickable { onResumeHistory(h) }
                            .padding(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(
                            modifier = Modifier
                                .width(116.dp)
                                .height(66.dp)
                                .clip(RoundedCornerShape(7.dp))
                        ) {
                            KvImage(url = h.backdrop, contentDescription = h.title, modifier = Modifier.fillMaxSize())
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(3.dp)
                                    .align(Alignment.BottomStart)
                                    .background(Color(0x44FFFFFF))
                            ) {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth(h.fraction.coerceIn(0.05f, 1f))
                                        .fillMaxHeight()
                                        .background(AccentRed)
                                )
                            }
                        }
                        Spacer(Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(h.title, color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(
                                text = listOfNotNull(h.subtitle.takeIf { it.isNotBlank() }, fmtTime(h.positionMs)).joinToString(" • "),
                                color = TextMuted,
                                fontSize = 12.sp
                            )
                        }
                        Icon(Icons.Default.PlayArrow, contentDescription = "Resume", tint = TextPrimary)
                    }
                }
            }
        }
    }
}

@Composable
private fun SettingsScreen(
    audioPref: String,
    onAudioPrefChange: (String) -> Unit,
    onClearHistory: () -> Unit
) {
    val scope = rememberCoroutineScope()
    val context=LocalContext.current
    var statusText by remember { mutableStateOf("Tap to check") }
    var statusOk by remember { mutableStateOf<Boolean?>(null) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding().verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp)
    ) {
        Spacer(Modifier.height(10.dp))
        Text("Settings", color = TextPrimary, fontSize = 24.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(18.dp))

        val accountScope=rememberCoroutineScope()
        Text(Account.user?.optString("name") ?: "Guest profile",fontWeight=FontWeight.Bold,fontSize=18.sp)
        Spacer(Modifier.height(6.dp))
        Text("Sync My List, viewing progress and reminders.",color=TextSecondary,fontSize=13.sp)
        Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            Button(onClick={
                if(Account.user==null) Account.login=true
                else accountScope.launch {
                    runCatching { send("/api/auth/logout",JSONObject()) }
                    KynovueApi.forgetSession()
                    Account.load(null)
                }
            }) {Text(if(Account.user==null) "Sign in" else "Sign out",color=Color.White)}
            OutlinedButton(onClick={ context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW,android.net.Uri.parse(KynovueApi.BASE_URL))) }) { Text("Website",color=Color.White) }
        }
        Spacer(Modifier.height(18.dp))
        Text("Default Audio Language", color = TextSecondary, fontSize = 13.sp, fontWeight = FontWeight.Medium)
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("hi" to "Hindi First", "en" to "English First", "orig" to "Original").forEach { (code, label) ->
                val sel = audioPref == code
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (sel) AccentRed else SurfaceCard)
                        .border(1.dp, if (sel) AccentRed else Hairline, RoundedCornerShape(10.dp))
                        .clickable { onAudioPrefChange(code) }
                        .padding(horizontal = 14.dp, vertical = 10.dp)
                ) {
                    Text(label, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                }
            }
        }

        Spacer(Modifier.height(24.dp))
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(SurfaceCard)
                .border(1.dp, Hairline, RoundedCornerShape(12.dp))
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable {
                        statusText = "Checking..."
                        scope.launch {
                            val (ok, msg) = KynovueApi.checkHealth()
                            statusOk = ok
                            statusText = msg
                        }
                    }
                    .padding(16.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text("Server Status", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Medium)
                    Text("kynovue.bond", color = TextMuted, fontSize = 12.sp)
                }
                Text(
                    text = statusText,
                    color = when (statusOk) {
                        true -> Color(0xFF4ADE80)
                        false -> Color(0xFFF87171)
                        null -> TextSecondary
                    },
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Medium
                )
            }
            HorizontalDivider(color = Hairline)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(onClick = onClearHistory)
                    .padding(16.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Clear history on this device", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Medium)
                Text("Clear", color = AccentRed, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }
            HorizontalDivider(color = Hairline)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("App Version", color = TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.Medium)
                Text("Kynovue+ ${BuildConfig.VERSION_NAME}", color = TextMuted, fontSize = 13.sp)
            }
        }
    }
}

@Composable
private fun TitleDetailSheet(
    preview: KvTitle,
    store: LocalStore,
    isInMyList: Boolean,
    onToggleMyList: (KvTitle) -> Unit,
    onSelectSimilar: (KvTitle) -> Unit,
    onPlay: (PlayRequest) -> Unit,
    onClose: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var detail by remember(preview.id) { mutableStateOf<KvDetail?>(null) }
    var loading by remember(preview.id) { mutableStateOf(true) }
    var selectedSeasonId by remember(preview.id) { mutableStateOf<String?>(null) }
    var episodes by remember(preview.id) { mutableStateOf<List<KvEpisode>>(emptyList()) }
    var epsLoading by remember(preview.id) { mutableStateOf(false) }

    LaunchedEffect(preview.id) {
        loading = true

        runCatching { KynovueApi.getTitleDetail(preview.id) }
            .onSuccess { d ->
                detail = d
                selectedSeasonId = d.seasons.firstOrNull()?.id
                episodes = d.episodes.distinctBy {it.id}
            }
        loading = false
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxWidth()
            .fillMaxHeight(0.88f),
        contentPadding = PaddingValues(bottom = 28.dp)
    ) {
        // Backdrop banner
        item {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(215.dp)
                    .background(BgObsidian)
            ) {
                val imgUrl = detail?.backdrop?.ifBlank { preview.backdrop } ?: preview.backdrop
                KvImage(url = imgUrl, contentDescription = preview.title, modifier = Modifier.fillMaxSize())
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(100.dp)
                        .align(Alignment.BottomCenter)
                        .background(Brush.verticalGradient(listOf(Color.Transparent, SurfaceCard)))
                )
                IconButton(
                    onClick = onClose,
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(10.dp)
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(Color(0x9909090B))
                ) {
                    Icon(Icons.Default.Close, contentDescription = "Close", tint = Color.White, modifier = Modifier.size(18.dp))
                }
            }
        }

        // Title + Metadata + Actions
        item {
            Column(modifier = Modifier.padding(horizontal = 18.dp)) {
                val d = detail
                Text(
                    text = d?.title ?: preview.title,
                    color = TextPrimary,
                    fontSize = 24.sp,
                    fontWeight = FontWeight.Bold
                )
                Spacer(Modifier.height(6.dp))
                val meta = listOfNotNull(
                    (d?.rating ?: preview.rating).takeIf { it.isNotBlank() }?.let { "★ $it" },
                    (d?.year ?: preview.year).takeIf { it.isNotBlank() },
                    (if(d!=null && d.seasons.isNotEmpty()) {
                        if(d.seasons.size==1) "1 Season" else "${d.seasons.size} Seasons"
                    } else d?.runtime ?: preview.runtime).takeIf { it.isNotBlank() },
                    (d?.ua ?: preview.ua).takeIf { it.isNotBlank() }
                ).joinToString("  •  ")
                if (meta.isNotBlank()) {
                    Text(meta, color = TextSecondary, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                }

                Spacer(Modifier.height(14.dp))
                val saved = remember(preview.id,store) {store.getHistory().firstOrNull {it.parentId==preview.id && it.positionMs>5000 && (it.durationMs==0L || it.positionMs<it.durationMs-15000)}}
                val firstPlayId = if (d?.type == "t" && episodes.isNotEmpty()) episodes.first().id else preview.id
                val firstSub = if (d?.type == "t" && episodes.isNotEmpty()) "E${episodes.first().ep} • ${episodes.first().title}" else ""

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Button(
                        enabled=!loading && !epsLoading && (d?.type!="t" || episodes.isNotEmpty() || saved!=null),
                        onClick = {
                            onPlay(
                                PlayRequest(
                                    parentId = preview.id,
                                    playId = saved?.playId ?: firstPlayId,
                                    title = d?.title ?: preview.title,
                                    subtitle = saved?.subtitle ?: firstSub,
                                    backdrop = d?.backdrop ?: preview.backdrop,
                                    type = d?.type ?: preview.type
                                )
                            )
                        },
                        modifier = Modifier.weight(1.3f).height(46.dp),
                        shape = RoundedCornerShape(8.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Color.White)
                    ) {
                        Icon(Icons.Default.PlayArrow, contentDescription = null, tint = Color.Black, modifier = Modifier.size(22.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = if (saved != null && saved.positionMs > 5000L) "Resume ${fmtTime(saved.positionMs)}" else "Play",
                            color = Color.Black,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }

                    Button(
                        onClick = { onToggleMyList(if(d==null) preview else preview.copy(title=d.title,year=d.year,type=d.type,poster=d.poster,backdrop=d.backdrop)) },
                        modifier = Modifier.weight(1f).height(46.dp),
                        shape = RoundedCornerShape(8.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = SurfaceElevated)
                    ) {
                        Icon(
                            if (isInMyList) Icons.Default.Check else Icons.Default.Add,
                            contentDescription = null,
                            tint = TextPrimary,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(if (isInMyList) "Saved" else "My List", color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Medium)
                    }
                }

                if (loading) {
                    Spacer(Modifier.height(18.dp))
                    LinearProgressIndicator(color = AccentRed, trackColor = Hairline, modifier = Modifier.fillMaxWidth())
                }

                val shareContext=LocalContext.current
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick={ shareContext.shareLink(KynovueApi.BASE_URL+"/title/"+android.net.Uri.encode(preview.id)) }) {
                        Text("Share ↗",color=Color.White)
                    }
                    if (d!=null && d.type=="t") Reminder(d.id,d.title,detail=d)
                }
                if (!d?.desc.isNullOrBlank()) {
                    Spacer(Modifier.height(14.dp))
                    Text(d!!.desc, color = Color(0xFFD4D4D8), fontSize = 14.sp, lineHeight = 20.sp)
                }
                if (!d?.genre.isNullOrBlank()) {
                    Spacer(Modifier.height(8.dp))
                    Text("Genres: ${d!!.genre}", color = TextMuted, fontSize = 12.sp)
                }
                if (!d?.cast.isNullOrBlank()) {
                    Spacer(Modifier.height(4.dp))
                    Text("Cast: ${d!!.cast}", color = TextMuted, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
        }

        // Seasons & Episodes (for Series)
        val seasons = detail?.seasons.orEmpty()
        if (seasons.isNotEmpty()) {
            item {
                Column(modifier = Modifier.padding(top = 18.dp)) {
                    Text(
                        "Episodes",
                        color = TextPrimary,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 18.dp)
                    )
                    Spacer(Modifier.height(10.dp))
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 18.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        items(seasons, key = { it.id }) { s ->
                            val sel = s.id == selectedSeasonId
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(if (sel) AccentRed else SurfaceElevated)
                                    .clickable {
                                        selectedSeasonId = s.id
                                        episodes = emptyList()
                                        epsLoading = true
                                        scope.launch {
                                            val loaded = runCatching { KynovueApi.getEpisodes(s.id, preview.id) }
                                                .getOrDefault(emptyList())
                                            if (selectedSeasonId == s.id) {
                                                episodes = loaded.distinctBy { it.id }
                                                epsLoading = false
                                            }
                                        }
                                    }
                                    .padding(horizontal = 14.dp, vertical = 8.dp)
                            ) {
                                Text("Season ${s.number}", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    if (epsLoading) {
                        LinearProgressIndicator(
                            color = AccentRed,
                            trackColor = Hairline,
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 18.dp)
                        )
                    }
                }
            }

            items(episodes, key = { it.id }) { ep ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable {
                            onPlay(
                                PlayRequest(
                                    parentId = preview.id,
                                    playId = ep.id,
                                    title = detail?.title ?: preview.title,
                                    subtitle = "E${ep.ep} • ${ep.title}",
                                    backdrop = detail?.backdrop ?: preview.backdrop,
                                    type = "t"
                                )
                            )
                        }
                        .padding(horizontal = 18.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(Modifier.size(100.dp,58.dp).clip(RoundedCornerShape(8.dp)).background(SurfaceElevated)) {
                        KvImage(ep.image,ep.title,Modifier.fillMaxSize())
                        Text("E"+ep.ep,color=TextPrimary,fontSize=11.sp,fontWeight=FontWeight.Bold,
                            modifier=Modifier.align(Alignment.BottomStart).background(Color(0xbb000000)).padding(horizontal=5.dp,vertical=2.dp))
                    }
                    Spacer(Modifier.width(12.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(ep.title, color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (ep.runtime.isNotBlank() || ep.desc.isNotBlank()) {
                            Text(
                                text = listOfNotNull(ep.runtime.takeIf { it.isNotBlank() }, ep.desc.takeIf { it.isNotBlank() }).joinToString(" • "),
                                color = TextMuted,
                                fontSize = 12.sp,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                    Icon(Icons.Default.PlayArrow, contentDescription = "Play episode", tint = TextSecondary)
                }
            }
        }

        // More Like This
        val similar = detail?.similar.orEmpty()
        if (similar.isNotEmpty()) {
            item {
                Column(modifier = Modifier.padding(top = 18.dp)) {
                    SectionHeader("More Like This")
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 18.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        items(similar, key = { it.id }) { s ->
                            LandscapeCard(item = s, onClick = { onSelectSimilar(s) })
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SectionHeader(title: String, padded: Boolean = true) {
    Text(
        text = title,
        color = TextPrimary,
        fontSize = 17.sp,
        fontWeight = FontWeight.Bold,
        modifier = Modifier.padding(
            start = if (padded) 16.dp else 0.dp,
            end = if (padded) 16.dp else 0.dp,
            bottom = 10.dp
        )
    )
}

@Composable
internal fun LandscapeCard(item: KvTitle, onClick: () -> Unit) {
    Column(
        modifier = Modifier
            .width(172.dp)
            .clickable(onClick = onClick)
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(98.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(SurfaceCard)
        ) {
            KvImage(url = item.backdrop.ifBlank { item.poster }, contentDescription = item.title, modifier = Modifier.fillMaxSize())
            if (item.rating.isNotBlank()) {
                Row(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(6.dp)
                        .clip(RoundedCornerShape(5.dp))
                        .background(Color(0xBB09090B))
                        .padding(horizontal = 5.dp, vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.Default.Star, contentDescription = null, tint = Color(0xFFFACC15), modifier = Modifier.size(10.dp))
                    Spacer(Modifier.width(2.dp))
                    Text(item.rating, color = TextPrimary, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }
        Spacer(Modifier.height(5.dp))
        Text(
            text = item.title,
            color = TextPrimary,
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun Top10Card(rank: Int, item: KvTitle, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .height(106.dp)
            .clickable(onClick = onClick),
        verticalAlignment = Alignment.Bottom
    ) {
        Text(
            text = "$rank",
            color = Color(0xFF27272A),
            fontSize = 68.sp,
            fontWeight = FontWeight.Black,
            modifier = Modifier.padding(end = 2.dp)
        )
        Box(
            modifier = Modifier
                .width(164.dp)
                .height(96.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(SurfaceCard)
        ) {
            KvImage(url = item.backdrop.ifBlank { item.poster }, contentDescription = item.title, modifier = Modifier.fillMaxSize())
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(42.dp)
                    .align(Alignment.BottomCenter)
                    .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xDD09090B))))
            )
            Text(
                text = item.title,
                color = TextPrimary,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .padding(horizontal = 8.dp, vertical = 6.dp)
            )
        }
    }
}

@Composable
private fun GridCard(item: KvTitle, onClick: () -> Unit) {
    Column(modifier = Modifier.fillMaxWidth().clickable(onClick = onClick)) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .clip(RoundedCornerShape(10.dp))
                .background(SurfaceCard)
        ) {
            KvImage(url = item.backdrop.ifBlank { item.poster }, contentDescription = item.title, modifier = Modifier.fillMaxSize())
            if (item.rating.isNotBlank()) {
                Row(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(6.dp)
                        .clip(RoundedCornerShape(5.dp))
                        .background(Color(0xBB09090B))
                        .padding(horizontal = 5.dp, vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.Default.Star, contentDescription = null, tint = Color(0xFFFACC15), modifier = Modifier.size(10.dp))
                    Spacer(Modifier.width(2.dp))
                    Text(item.rating, color = TextPrimary, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }
        Spacer(Modifier.height(5.dp))
        Text(
            text = item.title,
            color = TextPrimary,
            fontSize = 13.sp,
            fontWeight = FontWeight.Medium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        if (item.year.isNotBlank()) {
            Text(item.year, color = TextMuted, fontSize = 11.sp)
        }
    }
}

@Composable
private fun KvImage(url: String, contentDescription: String, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    AsyncImage(
        model = ImageRequest.Builder(context)
            .data(url)
            .allowHardware(true)
            .addHeader("User-Agent", KynovueApi.USER_AGENT)
            .addHeader("Referer", "${KynovueApi.BASE_URL}/")
            .crossfade(false)
            .build(),
        contentDescription = contentDescription,
        contentScale = ContentScale.Crop,
        modifier = modifier
    )
}
