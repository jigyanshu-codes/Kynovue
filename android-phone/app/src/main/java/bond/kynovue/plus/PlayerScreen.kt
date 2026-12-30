package bond.kynovue.plus

import android.app.Activity
import android.content.pm.ActivityInfo
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.IconButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

data class PlayRequest(
    val parentId: String,
    val playId: String,
    val title: String,
    val subtitle: String = "",
    val backdrop: String = "",
    val type: String = "m",
    val room: String = "",
    val seasonId:String? = null
)

private enum class TrackSheet { NONE, QUALITY, AUDIO, SUBTITLES, EPISODES }

private data class VideoQualityOption(
    val label: String,
    val group: Tracks.Group?,
    val trackIndex: Int,
    val sourceUrl: String? = null
)

@OptIn(UnstableApi::class)
@ExperimentalMaterial3Api
@Composable
fun PlayerScreen(
    request: PlayRequest,
    store: LocalStore,
    onEpisode:(PlayRequest)->Unit,
    onBack: () -> Unit
) {
    val activity=LocalContext.current as? Activity
    DisposableEffect(activity) {
        val window = activity?.window
        val prevOrientation = activity?.requestedOrientation ?: ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        val controller = window?.let { WindowCompat.getInsetsController(it, it.decorView) }
        controller?.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller?.hide(WindowInsetsCompat.Type.systemBars())

        onDispose {
            controller?.show(WindowInsetsCompat.Type.systemBars())
            activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            activity?.window?.decorView?.postDelayed({
                activity.requestedOrientation = prevOrientation
            }, 300)
        }
    }

    key(request.playId) { Playback(request,store,onEpisode,onBack) }
}

@OptIn(UnstableApi::class)
@ExperimentalMaterial3Api
@Composable
private fun Playback(request:PlayRequest,store:LocalStore,onEpisode:(PlayRequest)->Unit,onBack:()->Unit) {
    val context = LocalContext.current

    var stream by remember { mutableStateOf<KvStream?>(null) }
    var activeSourceUrl by remember { mutableStateOf("") }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var showControls by remember { mutableStateOf(true) }
    var activeSheet by remember { mutableStateOf(TrackSheet.NONE) }
    var isPlaying by remember { mutableStateOf(false) }
    var isBuffering by remember { mutableStateOf(true) }
    var positionMs by remember { mutableLongStateOf(0L) }
    var durationMs by remember { mutableLongStateOf(0L) }
    var isScrubbing by remember { mutableStateOf(false) }
    var scrubValue by remember { mutableFloatStateOf(0f) }
    var seekFlashText by remember { mutableStateOf<String?>(null) }
    var playbackSpeed by remember { mutableFloatStateOf(1f) }
    var zoomMode by remember { mutableStateOf(false) }
    var selectedQualityLabel by remember { mutableStateOf("Auto") }
    var selectedSubLabel by remember { mutableStateOf("Off") }
    var selectedAudioLabel by remember { mutableStateOf("Default") }

    var audioTracks by remember { mutableStateOf<List<Pair<String, Tracks.Group>>>(emptyList()) }
    var subTracks by remember { mutableStateOf<List<Pair<String, Tracks.Group>>>(emptyList()) }
    var videoQualities by remember { mutableStateOf<List<VideoQualityOption>>(emptyList()) }

    val preferredLangs = remember {
        when (store.getAudioPref()) {
            "en" -> arrayOf("en", "eng", "hi", "hin")
            "orig" -> emptyArray()
            else -> arrayOf("hi", "hin", "en", "eng")
        }
    }

    val trackSelector = remember {
        DefaultTrackSelector(context).apply {
            val builder = buildUponParameters().setPreferredTextLanguages("en", "hi")
            if (preferredLangs.isNotEmpty()) {
                builder.setPreferredAudioLanguages(*preferredLangs)
            }
            setParameters(builder)
        }
    }

    val player = remember {
        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(
                /* minBufferMs = */ 15_000,
                /* maxBufferMs = */ 60_000,
                /* bufferForPlaybackMs = */ 1_000,
                /* bufferForPlaybackAfterRebufferMs = */ 2_000
            )
            .build()
        ExoPlayer.Builder(context)
            .setTrackSelector(trackSelector)
            .setLoadControl(loadControl)
            .build()
    }

    val yearKey=remember { "recap_"+java.util.Calendar.getInstance().get(java.util.Calendar.YEAR) }
    var seconds by remember { mutableLongStateOf(store.marker(yearKey)) }
    var retrySeq by remember { mutableIntStateOf(0) }

    fun loadMedia(s: KvStream, hlsUrl: String, seekMs: Long, enableSubUrl: String? = null) {
        val dsFactory = OkHttpDataSource.Factory(KynovueApi.client)
            .setUserAgent(s.userAgent)
        // Only attach the chosen subtitle track (saves up to 16 parallel requests at startup)
        val subConfigs = if (enableSubUrl != null) {
            val chosen = s.subtitles.firstOrNull { it.url == enableSubUrl }
            if (chosen != null) {
                listOf(
                    MediaItem.SubtitleConfiguration.Builder(Uri.parse(chosen.url))
                        .setMimeType(MimeTypes.TEXT_VTT)
                        .setLabel(chosen.label)
                        .setLanguage(chosen.label.take(2).lowercase())
                        .setSelectionFlags(C.SELECTION_FLAG_DEFAULT)
                        .build()
                )
            } else emptyList()
        } else emptyList()
        val mediaItem = MediaItem.Builder()
            .setUri(hlsUrl)
            .setMimeType(MimeTypes.APPLICATION_M3U8)
            .setSubtitleConfigurations(subConfigs)
            .build()
        val hlsSource = HlsMediaSource.Factory(dsFactory).createMediaSource(mediaItem)
        activeSourceUrl = hlsUrl
        player.setMediaSource(hlsSource)
        player.prepare()
        if (seekMs > 2000L) {
            player.seekTo(seekMs)
        }
        player.playWhenReady = true
    }

    // Lock landscape + immersive fullscreen while watching
    DisposableEffect(Unit) {
        val errorListener = object : Player.Listener {
            override fun onPlayerError(error: PlaybackException) {
                isBuffering = false
                errorMsg = error.errorCodeName
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                isBuffering = playbackState == Player.STATE_BUFFERING
            }

            override fun onIsPlayingChanged(playing: Boolean) {
                isPlaying = playing
            }
        }
        player.addListener(errorListener)

            onDispose {
            player.removeListener(errorListener)
            val pos = player.currentPosition.coerceAtLeast(0L)
            val dur = player.duration.coerceAtLeast(0L)
            if (pos >= 3000L) {
                store.saveProgress(
                    WatchProgress(
                        parentId = request.parentId,
                        playId = request.playId,
                        title = request.title,
                        subtitle = request.subtitle,
                        backdrop = request.backdrop,
                        type = request.type,
                        positionMs = pos,
                        durationMs = dur,
                        updatedAt = System.currentTimeMillis()
                    )
                )
            }
            store.mark(yearKey,seconds)
            player.release()
        }
    }

    BackHandler {
        if (activeSheet != TrackSheet.NONE) {
            activeSheet = TrackSheet.NONE
        } else {
            onBack()
        }
    }

    LaunchedEffect(request.playId, retrySeq) {
        errorMsg = null
        stream = null
        try {
            val s = KynovueApi.resolveStream(request.playId)
            stream = s
            val saved = store.getProgressFor(request.playId)
            val startPos = if (saved != null && saved.positionMs > 5000L && (saved.durationMs == 0L || saved.positionMs < saved.durationMs - 15000L)) {
                saved.positionMs
            } else 0L
            // Default subtitles off unless user enables
            player.trackSelectionParameters = player.trackSelectionParameters
                .buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                .build()
            loadMedia(s, s.hlsUrl, startPos)
        } catch (t: Throwable) {
            errorMsg = "Check your connection or try another title."
        }
    }

    LaunchedEffect(player) {
        var tick = 0
        var playingTicks = 0
        while (true) {
            isPlaying = player.isPlaying
            if (!isScrubbing) {
                positionMs = player.currentPosition.coerceAtLeast(0L)
            }
            durationMs = player.duration.coerceAtLeast(0L)

            val audios = mutableListOf<Pair<String, Tracks.Group>>()
            val subs = mutableListOf<Pair<String, Tracks.Group>>()
            val qualities = mutableListOf<VideoQualityOption>()

            for (group in player.currentTracks.groups) {
                when (group.type) {
                    C.TRACK_TYPE_AUDIO -> {
                        if (group.length > 0) {
                            val fmt = group.getTrackFormat(0)
                            val label = fmt.label ?: fmt.language?.uppercase() ?: "Audio ${audios.size + 1}"
                            audios.add(label to group)
                            if (group.isSelected && selectedAudioLabel == "Default") {
                                selectedAudioLabel = label
                            }
                        }
                    }
                    C.TRACK_TYPE_TEXT -> {
                        if (group.length > 0) {
                            val fmt = group.getTrackFormat(0)
                            val label = fmt.label ?: fmt.language?.uppercase() ?: "Subtitle ${subs.size + 1}"
                            subs.add(label to group)
                        }
                    }
                    C.TRACK_TYPE_VIDEO -> {
                        for (i in 0 until group.length) {
                            val fmt = group.getTrackFormat(i)
                            if (fmt.height > 0) {
                                val lbl = "${fmt.height}p"
                                if (qualities.none { it.label == lbl }) {
                                    qualities.add(VideoQualityOption(lbl, group, i))
                                }
                            }
                        }
                    }
                }
            }

            if (audios.isNotEmpty()) audioTracks = audios
            if (subs.isNotEmpty()) subTracks = subs
            if (qualities.isNotEmpty()) {
                videoQualities = qualities.sortedByDescending {
                    it.label.removeSuffix("p").toIntOrNull() ?: 0
                }
            }

            if(isPlaying && ++playingTicks%2==0) {
                seconds++
                if(seconds%30L==0L) store.mark(yearKey,seconds)
            }
            tick++
            if (tick % 10 == 0 && positionMs >= 3000L) {
                store.saveProgress(
                    WatchProgress(
                        parentId = request.parentId,
                        playId = request.playId,
                        title = request.title,
                        subtitle = request.subtitle,
                        backdrop = request.backdrop,
                        type = request.type,
                        positionMs = positionMs,
                        durationMs = durationMs,
                        updatedAt = System.currentTimeMillis()
                    )
                )
            }
            if(tick%40==0 && positionMs>=3000L && Account.user!=null) {
                val entry=store.getProgressFor(request.playId)
                if(entry!=null) launch { syncHistory(entry) }
            }
            delay(500)
        }
    }

    LaunchedEffect(seekFlashText) {
        if (seekFlashText != null) {
            delay(750)
            seekFlashText = null
        }
    }

    LaunchedEffect(showControls, activeSheet, isPlaying) {
        if (showControls && activeSheet == TrackSheet.NONE && isPlaying) {
            delay(4000)
            showControls = false
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
    ) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    this.player = player
                    useController = false
                    keepScreenOn = true
                }
            },
            update = { view ->
                view.resizeMode = if (zoomMode) {
                    AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                } else {
                    AspectRatioFrameLayout.RESIZE_MODE_FIT
                }
            },
            modifier = Modifier.fillMaxSize()
        )

        // Touch gesture layer: tap toggles controls, double-tap left/right seeks 10s
        Box(
            modifier = Modifier
                .fillMaxSize()
                .pointerInput(Unit) {
                    detectTapGestures(
                        onTap = {
                            if (activeSheet != TrackSheet.NONE) {
                                activeSheet = TrackSheet.NONE
                            } else {
                                showControls = !showControls
                            }
                        },
                        onDoubleTap = { offset ->
                            val isLeft = offset.x < size.width / 2f
                            val delta = if (isLeft) -10_000L else 10_000L
                            val target = (player.currentPosition + delta)
                                .coerceIn(0L, player.duration.coerceAtLeast(0L))
                            player.seekTo(target)
                            seekFlashText = if (isLeft) "-10s" else "+10s"
                        }
                    )
                }
        )

        // Show spinner during buffering even when controls are auto-hidden
        if (isBuffering && !showControls && stream != null && errorMsg == null) {
            CircularProgressIndicator(
                color = Color(0xFFE50914),
                strokeWidth = 3.5.dp,
                modifier = Modifier.align(Alignment.Center).size(44.dp)
            )
        }

        // Loading indicator
        if (stream == null && errorMsg == null) {
            Column(
                modifier = Modifier.align(Alignment.Center),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                CircularProgressIndicator(
                    color = Color(0xFFE50914),
                    strokeWidth = 3.dp,
                    modifier = Modifier.size(44.dp)
                )
                Spacer(Modifier.height(12.dp))
                Text("Loading stream...", color = Color(0xFFD4D4D8), fontSize = 14.sp)
            }
        }

        // Error state
        errorMsg?.let { msg ->
            Column(
                modifier = Modifier
                    .align(Alignment.Center)
                    .padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text("Could not play video", color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.height(6.dp))
                Text(msg, color = Color(0xFFA1A1AA), fontSize = 13.sp)
                Spacer(Modifier.height(16.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    PrimaryAction(
                        onClick = { retrySeq++ },
                        colors = ButtonDefaults.buttonColors(containerColor = Color.White)
                    ) {
                        Text("Retry", color = Color.Black, fontWeight = FontWeight.Bold)
                    }
                    PrimaryAction(
                        onClick = onBack,
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFE50914))
                    ) {
                        Text("Go Back", color = Color.White, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }

        // Seek flash feedback
        AnimatedVisibility(
            visible = seekFlashText != null,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.align(Alignment.Center)
        ) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(24.dp))
                    .background(Color(0xCC09090B))
                    .padding(horizontal = 20.dp, vertical = 10.dp)
            ) {
                Text(
                    text = seekFlashText.orEmpty(),
                    color = Color.White,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold
                )
            }
        }

        // Netflix-style Controls Overlay
        AnimatedVisibility(
            visible = showControls && stream != null,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize()
        ) {
            Box(modifier = Modifier.fillMaxSize()) {
                // Top bar
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .align(Alignment.TopCenter)
                        .background(Brush.verticalGradient(listOf(Color(0xCC000000), Color.Transparent)))
                        .padding(start=16.dp,end=74.dp,top=12.dp,bottom=12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(modifier=Modifier.glass(),onClick = onBack) {
                        Glyph(R.drawable.kv_back, contentDescription = "Back", tint = Color.White)
                    }
                    Spacer(Modifier.width(6.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = request.title,
                            color = Color.White,
                            fontSize = 16.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        if (request.subtitle.isNotBlank()) {
                            Text(
                                text = request.subtitle,
                                color = Color(0xFFD4D4D8),
                                fontSize = 12.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                    if(request.type=="t" && request.room.isBlank()) {
                        IconButton(modifier=Modifier.glass(),onClick={activeSheet=TrackSheet.EPISODES}) {
                            Glyph(R.drawable.kv_episodes,"Episodes",tint=Color.White)
                        }
                        Spacer(Modifier.width(10.dp))
                    }
                    IconButton(modifier=Modifier.glass(),onClick = { zoomMode = !zoomMode }) {
                        Glyph(
                            if(zoomMode) R.drawable.kv_exit_fullscreen else R.drawable.kv_fullscreen,
                            contentDescription = "Zoom Mode",
                            tint = if (zoomMode) Color(0xFFE50914) else Color.White
                        )
                    }
                }

                // Center transport controls
                Row(
                    modifier = Modifier.align(Alignment.Center),
                    horizontalArrangement = Arrangement.spacedBy(38.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(
                        onClick = {
                            player.seekTo((player.currentPosition - 10_000L).coerceAtLeast(0L))
                            seekFlashText = "-10s"
                        },
                        modifier = Modifier.size(52.dp)
                    ) {
                        Glyph(R.drawable.kv_rewind_10, contentDescription = "Back 10s", tint = Color.White, modifier = Modifier.size(36.dp))
                    }

                    if (isBuffering) {
                        Box(
                            modifier = Modifier.size(68.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            CircularProgressIndicator(
                                color = Color(0xFFE50914),
                                strokeWidth = 3.5.dp,
                                modifier = Modifier.size(44.dp)
                            )
                        }
                    } else {
                        IconButton(
                            onClick = { if (player.isPlaying) player.pause() else player.play() },
                            modifier = Modifier.size(68.dp)
                        ) {
                            Glyph(
                                if (isPlaying) R.drawable.kv_pause else R.drawable.kv_play,
                                contentDescription = if (isPlaying) "Pause" else "Play",
                                tint = Color.White,
                                modifier = Modifier.size(52.dp)
                            )
                        }
                    }

                    IconButton(
                        onClick = {
                            player.seekTo((player.currentPosition + 10_000L).coerceAtMost(player.duration.coerceAtLeast(0L)))
                            seekFlashText = "+10s"
                        },
                        modifier = Modifier.size(52.dp)
                    ) {
                        Glyph(R.drawable.kv_forward_10, contentDescription = "Forward 10s", tint = Color.White, modifier = Modifier.size(36.dp))
                    }
                }

                // Bottom slim Netflix scrub bar + Speed / Quality / Audio / Subtitles
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .align(Alignment.BottomCenter)
                        .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xE6000000))))
                        .padding(horizontal = 24.dp, vertical = 12.dp)
                ) {
                    val displayedPos = if (isScrubbing && durationMs > 0L) (scrubValue * durationMs).toLong() else positionMs
                    val sliderVal = if (isScrubbing) scrubValue else if (durationMs > 0L) (positionMs.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f) else 0f

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(fmtTime(displayedPos), color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                        Slider(
                            value = sliderVal,
                            onValueChange = {
                                isScrubbing = true
                                scrubValue = it
                            },
                            onValueChangeFinished = {
                                if (durationMs > 0L) {
                                    player.seekTo((scrubValue * durationMs).toLong())
                                }
                                isScrubbing = false
                            },
                            thumb = {
                                Box(
                                    modifier = Modifier
                                        .size(14.dp)
                                        .clip(CircleShape)
                                        .background(Color(0xFFE50914))
                                )
                            },
                            track = { state ->
                                val frac = ((state.value - state.valueRange.start) /
                                    (state.valueRange.endInclusive - state.valueRange.start)).coerceIn(0f, 1f)
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(3.dp)
                                        .clip(RoundedCornerShape(2.dp))
                                        .background(Color(0x55FFFFFF))
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth(frac)
                                            .fillMaxHeight()
                                            .background(Color(0xFFE50914))
                                    )
                                }
                            },
                            modifier = Modifier
                                .weight(1f)
                                .padding(horizontal = 12.dp)
                                .height(24.dp)
                        )
                        Text(fmtTime(durationMs), color = Color(0xFFD4D4D8), fontSize = 12.sp)
                    }

                    Spacer(Modifier.height(6.dp))




                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        ControlAction(
                            icon = R.drawable.kv_speed,
                            label = "Speed (${playbackSpeed}x)",
                            onClick = {
                                val speeds = listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f)
                                val next = speeds[(speeds.indexOf(playbackSpeed) + 1) % speeds.size]
                                playbackSpeed = next
                                player.playbackParameters = PlaybackParameters(next)
                            }
                        )

                        ControlAction(
                            icon = R.drawable.kv_quality,
                            label = "Quality ($selectedQualityLabel)",
                            onClick = { activeSheet = TrackSheet.QUALITY }
                        )

                        ControlAction(
                            icon = R.drawable.kv_volume_high,
                            label = if (audioTracks.size > 1) "Audio (${audioTracks.size})" else "Audio",
                            onClick = { activeSheet = TrackSheet.AUDIO }
                        )

                        ControlAction(
                            icon = R.drawable.kv_subtitles,
                            label = if (selectedSubLabel == "Off") "Subtitles" else "CC: $selectedSubLabel",
                            onClick = { activeSheet = TrackSheet.SUBTITLES }
                        )
                    }
                }
            }
        }

        // Track / Quality / Subtitle selector overlay
        if(stream!=null && errorMsg==null)
            Screening(player,request,store,showControls && activeSheet==TrackSheet.NONE,positionMs,durationMs)
        if (activeSheet != TrackSheet.NONE) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color(0xAA000000))
                    .clickable { activeSheet = TrackSheet.NONE }
            ) {
                Column(
                    modifier = Modifier
                        .align(Alignment.Center)
                        .width(if(activeSheet==TrackSheet.EPISODES) 464.dp else 340.dp)
                        .heightIn(max = 300.dp)
                        .glass(panel=true)
                        .clickable(enabled = false) {}
                        .padding(18.dp)
                ) {
                    Text(
                        text = when (activeSheet) {
                            TrackSheet.QUALITY -> "Video Quality"
                            TrackSheet.AUDIO -> "Audio Language"
                            TrackSheet.SUBTITLES -> "Subtitles"
                            TrackSheet.EPISODES -> "Episodes"
                            TrackSheet.NONE -> ""
                        },
                        color = Color.White,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Spacer(Modifier.height(10.dp))

                    if(activeSheet==TrackSheet.EPISODES) {
                        var retry by remember {mutableIntStateOf(0)}
                        var detail by remember {mutableStateOf<KvDetail?>(null)}
                        var loading by remember {mutableStateOf(true)}
                        LaunchedEffect(retry) {
                            loading=true
                            detail=runCatching {KynovueApi.getTitleDetail(request.parentId)}.getOrNull()
                            loading=false
                        }
                        val selection=rememberEpisodes(detail,request.seasonId)
                        val series=detail
                        if(loading) CircularProgressIndicator()
                        else if(series==null || (series.seasons.isEmpty() && series.episodes.isEmpty())) {
                            GlassAction(onClick={retry++}) {Text("Retry loading episodes")}
                        } else LazyColumn {
                            episodeRows(series,selection,request.playId) { ep ->
                                activeSheet=TrackSheet.NONE
                                if(ep.id!=request.playId) onEpisode(request.copy(playId=ep.id,
                                    subtitle="E${ep.ep} • ${ep.title}",seasonId=selection.season))
                            }
                        }
                    } else LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        when (activeSheet) {
                            TrackSheet.QUALITY -> {
                                item {
                                    SheetOptionRow("Auto (Recommended)", selectedQualityLabel == "Auto") {
                                        player.trackSelectionParameters = player.trackSelectionParameters
                                            .buildUpon()
                                            .clearOverridesOfType(C.TRACK_TYPE_VIDEO)
                                            .build()
                                        selectedQualityLabel = "Auto"
                                        activeSheet = TrackSheet.NONE
                                    }
                                }
                                itemsIndexed(videoQualities) { _, q ->
                                    SheetOptionRow(q.label, selectedQualityLabel == q.label) {
                                        q.group?.let { grp ->
                                            player.trackSelectionParameters = player.trackSelectionParameters
                                                .buildUpon()
                                                .setOverrideForType(TrackSelectionOverride(grp.mediaTrackGroup, q.trackIndex))
                                                .build()
                                            selectedQualityLabel = q.label
                                        }
                                        activeSheet = TrackSheet.NONE
                                    }
                                }
                                val extraSources = stream?.sources.orEmpty()
                                if (extraSources.size > 1) {
                                    itemsIndexed(extraSources) { _, src ->
                                        val isCur = activeSourceUrl == src.url
                                        SheetOptionRow("Source: ${src.label}", isCur) {
                                            stream?.let { s ->
                                                val pos = player.currentPosition
                                                selectedQualityLabel = src.label
                                                loadMedia(s, src.url, pos)
                                            }
                                            activeSheet = TrackSheet.NONE
                                        }
                                    }
                                }
                            }

                            TrackSheet.AUDIO -> {
                                if (audioTracks.isEmpty()) {
                                    item {
                                        Text("Default audio track", color = Color(0xFFA1A1AA), fontSize = 14.sp)
                                    }
                                } else {
                                    itemsIndexed(audioTracks) { _, (label, group) ->
                                        SheetOptionRow(label, selectedAudioLabel == label) {
                                            player.trackSelectionParameters = player.trackSelectionParameters
                                                .buildUpon()
                                                .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, 0))
                                                .build()
                                            selectedAudioLabel = label
                                            activeSheet = TrackSheet.NONE
                                        }
                                    }
                                }
                            }

                            TrackSheet.SUBTITLES -> {
                                item {
                                    SheetOptionRow("Off", selectedSubLabel == "Off") {
                                        player.trackSelectionParameters = player.trackSelectionParameters
                                            .buildUpon()
                                            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                                            .build()
                                        selectedSubLabel = "Off"
                                        activeSheet = TrackSheet.NONE
                                    }
                                }
                                val rawSubs = stream?.subtitles.orEmpty()
                                if (rawSubs.isNotEmpty()) {
                                    itemsIndexed(rawSubs) { _, sub ->
                                        SheetOptionRow(sub.label, selectedSubLabel == sub.label) {
                                            stream?.let { s ->
                                                val pos = player.currentPosition
                                                selectedSubLabel = sub.label
                                                player.trackSelectionParameters = player.trackSelectionParameters
                                                    .buildUpon()
                                                    .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                                                    .build()
                                                loadMedia(s, activeSourceUrl.ifBlank { s.hlsUrl }, pos, sub.url)
                                            }
                                            activeSheet = TrackSheet.NONE
                                        }
                                    }
                                } else if (subTracks.isNotEmpty()) {
                                    itemsIndexed(subTracks) { _, (label, group) ->
                                        SheetOptionRow(label, selectedSubLabel == label) {
                                            player.trackSelectionParameters = player.trackSelectionParameters
                                                .buildUpon()
                                                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                                                .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, 0))
                                                .build()
                                            selectedSubLabel = label
                                            activeSheet = TrackSheet.NONE
                                        }
                                    }
                                } else {
                                    item {
                                        Text(
                                            "No subtitles available for this stream.",
                                            color = Color(0xFFA1A1AA),
                                            fontSize = 13.sp,
                                            modifier = Modifier.padding(top = 6.dp)
                                        )
                                    }
                                }
                            }

                            TrackSheet.EPISODES,TrackSheet.NONE -> {}
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RowScope.ControlAction(
    icon: Int,
    label: String,
    enabled: Boolean = true,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .weight(1f).height(ActionHeight).glass()
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 6.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Glyph(
            icon,
            contentDescription = label,
            tint = if (enabled) Color.White else Color(0x66FFFFFF),
            modifier = Modifier.size(22.dp)
        )
        Spacer(Modifier.width(6.dp))
        Text(
            text = label,
            color = if (enabled) Color.White else Color(0x66FFFFFF),
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium,
            maxLines = 1
        )
    }
}

@Composable
private fun SheetOptionRow(label: String, selected: Boolean, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(ActionShape)
            .background(if (selected) Color(0x33E50914) else Color(0x18FFFFFF))
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            color = if (selected) Color.White else Color(0xFFD4D4D8),
            fontSize = 14.sp,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f)
        )
        if (selected) {
            Glyph(R.drawable.kv_added_to_my_list, contentDescription = null, tint = Color(0xFFE50914), modifier = Modifier.size(18.dp))
        }
    }
}

fun fmtTime(ms: Long): String {
    val total = (ms / 1000).coerceAtLeast(0)
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = total % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}
