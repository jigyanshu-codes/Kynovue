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
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.AspectRatio
import androidx.compose.material.icons.filled.Audiotrack
import androidx.compose.material.icons.filled.Forward10
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay10
import androidx.compose.material.icons.filled.Speed
import androidx.compose.material.icons.filled.Subtitles
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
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
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import kotlinx.coroutines.delay

data class PlayRequest(
    val parentId: String,
    val playId: String,
    val title: String,
    val subtitle: String = "",
    val backdrop: String = "",
    val type: String = "m"
)

private enum class TrackSheet { NONE, AUDIO, SUBTITLES }

@OptIn(UnstableApi::class)
@Composable
fun PlayerScreen(
    request: PlayRequest,
    store: LocalStore,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val activity = context as? Activity

    var stream by remember { mutableStateOf<KvStream?>(null) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var showControls by remember { mutableStateOf(true) }
    var activeSheet by remember { mutableStateOf(TrackSheet.NONE) }
    var isPlaying by remember { mutableStateOf(true) }
    var positionMs by remember { mutableLongStateOf(0L) }
    var durationMs by remember { mutableLongStateOf(0L) }
    var isScrubbing by remember { mutableStateOf(false) }
    var scrubValue by remember { mutableFloatStateOf(0f) }
    var seekFlashText by remember { mutableStateOf<String?>(null) }
    var playbackSpeed by remember { mutableFloatStateOf(1f) }
    var zoomMode by remember { mutableStateOf(false) }

    var audioTracks by remember { mutableStateOf<List<Pair<String, Tracks.Group>>>(emptyList()) }
    var subTracks by remember { mutableStateOf<List<Pair<String, Tracks.Group>>>(emptyList()) }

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
        ExoPlayer.Builder(context)
            .setTrackSelector(trackSelector)
            .build()
    }

    var retrySeq by remember { mutableIntStateOf(0) }

    // Lock landscape + immersive fullscreen while watching
    DisposableEffect(Unit) {
        val errorListener = object : Player.Listener {
            override fun onPlayerError(error: PlaybackException) {
                errorMsg = error.localizedMessage ?: error.errorCodeName
            }
        }
        player.addListener(errorListener)

        val window = activity?.window
        val prevOrientation = activity?.requestedOrientation ?: ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        val controller = window?.let { WindowCompat.getInsetsController(it, it.decorView) }
        controller?.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller?.hide(WindowInsetsCompat.Type.systemBars())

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
            player.release()
            controller?.show(WindowInsetsCompat.Type.systemBars())
            activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            // Restore unspecified shortly after so rotation behaves cleanly
            activity?.window?.decorView?.postDelayed({
                activity.requestedOrientation = prevOrientation
            }, 300)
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
            val dsFactory = OkHttpDataSource.Factory(KynovueApi.client)
                .setUserAgent(s.userAgent)
            val subConfigs = s.subtitles.take(10).map { sub ->
                MediaItem.SubtitleConfiguration.Builder(Uri.parse(sub.url))
                    .setMimeType(MimeTypes.TEXT_VTT)
                    .setLabel(sub.label)
                    .setSelectionFlags(if (sub.label.contains("English", true)) C.SELECTION_FLAG_DEFAULT else 0)
                    .build()
            }
            val mediaItem = MediaItem.Builder()
                .setUri(s.hlsUrl)
                .setMimeType(MimeTypes.APPLICATION_M3U8)
                .setSubtitleConfigurations(subConfigs)
                .build()
            val hlsSource = HlsMediaSource.Factory(dsFactory).createMediaSource(mediaItem)
            player.setMediaSource(hlsSource)
            player.prepare()

            val saved = store.getProgressFor(request.playId)
            if (saved != null && saved.positionMs > 5000L && (saved.durationMs == 0L || saved.positionMs < saved.durationMs - 15000L)) {
                player.seekTo(saved.positionMs)
            }
            player.playWhenReady = true
        } catch (t: Throwable) {
            errorMsg = t.message ?: "Playback failed"
        }
    }

    LaunchedEffect(player) {
        var tick = 0
        while (true) {
            isPlaying = player.isPlaying
            if (!isScrubbing) {
                positionMs = player.currentPosition.coerceAtLeast(0L)
            }
            durationMs = player.duration.coerceAtLeast(0L)

            val audios = mutableListOf<Pair<String, Tracks.Group>>()
            val subs = mutableListOf<Pair<String, Tracks.Group>>()
            for (group in player.currentTracks.groups) {
                if (group.length > 0) {
                    val fmt = group.getTrackFormat(0)
                    when (group.type) {
                        C.TRACK_TYPE_AUDIO -> {
                            val label = fmt.label ?: fmt.language?.uppercase() ?: "Audio ${audios.size + 1}"
                            audios.add(label to group)
                        }
                        C.TRACK_TYPE_TEXT -> {
                            val label = fmt.label ?: fmt.language?.uppercase() ?: "Subtitle ${subs.size + 1}"
                            subs.add(label to group)
                        }
                    }
                }
            }
            if (audios.isNotEmpty()) audioTracks = audios
            if (subs.isNotEmpty()) subTracks = subs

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
                    Button(
                        onClick = { retrySeq++ },
                        colors = ButtonDefaults.buttonColors(containerColor = Color.White)
                    ) {
                        Text("Retry", color = Color.Black, fontWeight = FontWeight.Bold)
                    }
                    Button(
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
                    .background(Color(0xBB09090B))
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

        // Controls overlay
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
                        .padding(horizontal = 16.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Color.White)
                    }
                    Spacer(Modifier.width(8.dp))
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
                    IconButton(onClick = { zoomMode = !zoomMode }) {
                        Icon(
                            Icons.Default.AspectRatio,
                            contentDescription = "Zoom Mode",
                            tint = if (zoomMode) Color(0xFFE50914) else Color.White
                        )
                    }
                }

                // Center transport controls
                Row(
                    modifier = Modifier.align(Alignment.Center),
                    horizontalArrangement = Arrangement.spacedBy(32.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(
                        onClick = {
                            player.seekTo((player.currentPosition - 10_000L).coerceAtLeast(0L))
                            seekFlashText = "-10s"
                        },
                        modifier = Modifier
                            .size(56.dp)
                            .clip(CircleShape)
                            .background(Color(0x66000000))
                    ) {
                        Icon(Icons.Default.Replay10, contentDescription = "Back 10s", tint = Color.White, modifier = Modifier.size(32.dp))
                    }

                    IconButton(
                        onClick = { if (player.isPlaying) player.pause() else player.play() },
                        modifier = Modifier
                            .size(72.dp)
                            .clip(CircleShape)
                            .background(Color(0x99000000))
                    ) {
                        Icon(
                            if (isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                            contentDescription = if (isPlaying) "Pause" else "Play",
                            tint = Color.White,
                            modifier = Modifier.size(44.dp)
                        )
                    }

                    IconButton(
                        onClick = {
                            player.seekTo((player.currentPosition + 10_000L).coerceAtMost(player.duration.coerceAtLeast(0L)))
                            seekFlashText = "+10s"
                        },
                        modifier = Modifier
                            .size(56.dp)
                            .clip(CircleShape)
                            .background(Color(0x66000000))
                    ) {
                        Icon(Icons.Default.Forward10, contentDescription = "Forward 10s", tint = Color.White, modifier = Modifier.size(32.dp))
                    }
                }

                // Bottom scrub bar + track buttons
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .align(Alignment.BottomCenter)
                        .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xDD000000))))
                        .padding(horizontal = 24.dp, vertical = 14.dp)
                ) {
                    val displayedPos = if (isScrubbing && durationMs > 0L) (scrubValue * durationMs).toLong() else positionMs
                    val sliderVal = if (isScrubbing) scrubValue else if (durationMs > 0L) (positionMs.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f) else 0f

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(fmtTime(displayedPos), color = Color.White, fontSize = 12.sp)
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
                            colors = SliderDefaults.colors(
                                thumbColor = Color(0xFFE50914),
                                activeTrackColor = Color(0xFFE50914),
                                inactiveTrackColor = Color(0x55FFFFFF)
                            ),
                            modifier = Modifier
                                .weight(1f)
                                .padding(horizontal = 12.dp)
                        )
                        Text(fmtTime(durationMs), color = Color(0xFFD4D4D8), fontSize = 12.sp)
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(24.dp, Alignment.CenterHorizontally),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .clickable {
                                    val speeds = listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f)
                                    val next = speeds[(speeds.indexOf(playbackSpeed) + 1) % speeds.size]
                                    playbackSpeed = next
                                    player.playbackParameters = PlaybackParameters(next)
                                }
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.Speed, contentDescription = null, tint = Color.White, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("${playbackSpeed}x", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                        }

                        if (audioTracks.isNotEmpty()) {
                            Row(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable { activeSheet = TrackSheet.AUDIO }
                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(Icons.Default.Audiotrack, contentDescription = null, tint = Color.White, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Audio (${audioTracks.size})", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                            }
                        }

                        if (subTracks.isNotEmpty()) {
                            Row(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable { activeSheet = TrackSheet.SUBTITLES }
                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(Icons.Default.Subtitles, contentDescription = null, tint = Color.White, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Subtitles", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                            }
                        }
                    }
                }
            }
        }

        // Audio / Subtitle selector panel
        if (activeSheet != TrackSheet.NONE) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color(0x99000000))
                    .clickable { activeSheet = TrackSheet.NONE }
            ) {
                Column(
                    modifier = Modifier
                        .align(Alignment.Center)
                        .width(320.dp)
                        .heightIn(max = 280.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color(0xFF141418))
                        .clickable(enabled = false) {}
                        .padding(18.dp)
                ) {
                    Text(
                        text = if (activeSheet == TrackSheet.AUDIO) "Audio Language" else "Subtitles",
                        color = Color.White,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Spacer(Modifier.height(10.dp))
                    LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (activeSheet == TrackSheet.SUBTITLES) {
                            item {
                                Text(
                                    text = "Off",
                                    color = Color(0xFFD4D4D8),
                                    fontSize = 15.sp,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(Color(0x1FFFFFFF))
                                        .clickable {
                                            player.trackSelectionParameters = player.trackSelectionParameters
                                                .buildUpon()
                                                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                                                .build()
                                            activeSheet = TrackSheet.NONE
                                        }
                                        .padding(horizontal = 14.dp, vertical = 10.dp)
                                )
                            }
                        }
                        val list = if (activeSheet == TrackSheet.AUDIO) audioTracks else subTracks
                        itemsIndexed(list) { _, (label, group) ->
                            Text(
                                text = label,
                                color = Color.White,
                                fontSize = 15.sp,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(Color(0x1FFFFFFF))
                                    .clickable {
                                        val b = player.trackSelectionParameters.buildUpon()
                                        if (activeSheet == TrackSheet.SUBTITLES) {
                                            b.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                                        }
                                        b.setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, 0))
                                        player.trackSelectionParameters = b.build()
                                        activeSheet = TrackSheet.NONE
                                    }
                                    .padding(horizontal = 14.dp, vertical = 10.dp)
                            )
                        }
                    }
                }
            }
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
