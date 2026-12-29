package bond.kynovue.tv

import android.net.Uri
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.view.PixelCopy
import android.view.SurfaceView
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.draw.clip
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.border
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import android.view.KeyEvent
import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.ui.PlayerView
import kotlinx.coroutines.delay

@OptIn(UnstableApi::class)
@Composable
fun PlayerScreen(detail: KvDetail?, episodes: List<KvEpisode>, onEpisode: (KvEpisode) -> Unit, playId: String, fallbackTitle: String = "", onBack: () -> Unit) {
    val context = LocalContext.current
    var stream by remember { mutableStateOf<KvStream?>(null) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var showControls by remember { mutableStateOf(true) }
    var menu by remember { mutableStateOf("") }
    var cursor by remember { mutableIntStateOf(0) }
    var selected by remember { mutableIntStateOf(0) }
    var timer by remember { mutableIntStateOf(0) }
    var videoSurface by remember { mutableStateOf<SurfaceView?>(null) }
    var pendingSeek by remember { mutableStateOf<Long?>(null) }
    var seekGeneration by remember { mutableIntStateOf(0) }
    var seeking by remember { mutableStateOf(false) }
    var tracks by remember { mutableStateOf(Tracks.EMPTY) }
    var speed by remember { mutableFloatStateOf(1f) }
    var creditsDismissed by remember { mutableStateOf(false) }
    var creditsChoice by remember { mutableIntStateOf(1) }
    var isPlaying by remember { mutableStateOf(true) }
    var isBuffering by remember { mutableStateOf(true) }
    var positionMs by remember { mutableLongStateOf(0L) }
    var durationMs by remember { mutableLongStateOf(0L) }

    val playBtnFocus = remember { FocusRequester() }

    val trackSelector = remember {
        DefaultTrackSelector(context).apply {
            setParameters(
                buildUponParameters()
                    .setPreferredAudioLanguages("hi", "hin", "en", "eng")
                    .setPreferredTextLanguages("en", "hi")
            )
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

    DisposableEffect(Unit) {
        val listener = object : Player.Listener {
            override fun onPlaybackStateChanged(playbackState: Int) {
                isBuffering = playbackState == Player.STATE_BUFFERING
                if (playbackState == Player.STATE_ENDED) {
                    player.pause()
                    showControls = true
                    selected = 0
                }
            }
            override fun onTracksChanged(value: Tracks) { tracks = value }
            override fun onPlayerError(error: androidx.media3.common.PlaybackException) {
                errorMsg = "Playback interrupted"
                isBuffering = false
            }
            override fun onPlayWhenReadyChanged(playing: Boolean, reason: Int) {
                isPlaying = playing
            }
        }
        player.addListener(listener)
        onDispose {
            player.removeListener(listener)
            player.release()
        }
    }

    LaunchedEffect(playId) {
        errorMsg = null
        stream = null
        isBuffering = true
        try {
            val s = KynovueApi.resolveStream(playId)
            stream = s
            val dsFactory = DefaultHttpDataSource.Factory()
                .setUserAgent(s.userAgent)
                .setDefaultRequestProperties(
                    mapOf(
                        "Cookie" to s.cookieHeader,
                        "Referer" to "${KynovueApi.BASE_URL}/"
                    )
                )
            val subConfigs = s.subtitles.distinctBy { it.url }.sortedBy {
                when {
                    it.label.contains("English", true) -> 0
                    it.label.contains("Hindi", true) -> 1
                    else -> 2
                }
            }.map { sub ->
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
            val hlsSource = DefaultMediaSourceFactory(dsFactory).createMediaSource(mediaItem)
            player.setMediaSource(hlsSource)
            player.prepare()
            player.playWhenReady = isPlaying
        } catch (t: Throwable) {
            errorMsg = t.message ?: "Playback failed"
            isBuffering = false
        }
    }

    val index = episodes.indexOfFirst { it.id == playId }
    val next = if (index >= 0) episodes.getOrNull(index + 1) else null
    val credits = next != null && !creditsDismissed && durationMs > 90000 &&
        durationMs - positionMs <= 30000 && menu.isEmpty() && !seeking
    val actions = buildList {
        add((if (isPlaying) "Pause" else "Play") to if (isPlaying) R.drawable.kv_pause else R.drawable.kv_play)
        add("Back 10 seconds" to R.drawable.kv_rewind_10)
        add("Forward 10 seconds" to R.drawable.kv_forward_10)
        if (next != null) add("Next episode" to R.drawable.kv_next_episode)
        if (episodes.isNotEmpty()) add("Episodes" to R.drawable.kv_episodes)
        add("Audio & subtitles" to R.drawable.kv_subtitles)
        add("Quality" to R.drawable.kv_quality)
        add("Speed" to R.drawable.kv_speed)
        add("Back" to R.drawable.kv_back)
    }
    val action = actions[selected].first
    val speeds = listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f)
    val choices by remember { derivedStateOf {
        buildList<Pair<String, () -> Unit>> {
            fun selectTrack(group: Tracks.Group, i: Int) {
                player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                    .setTrackTypeDisabled(group.type, false)
                    .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, i)).build()
            }
            when (menu) {
                "Episodes" -> episodes.forEach { ep ->
                    add("${ep.ep}.  ${ep.title}" to { if (ep.id != playId) onEpisode(ep) })
                }
                "Speed" -> speeds.forEach { rate ->
                    add((if (rate == speed) "✓   " else "") + "${rate}×" to {
                        speed = rate
                        player.setPlaybackSpeed(rate)
                    })
                }
                "Quality" -> {
                    add("Auto" to {
                        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                            .clearOverridesOfType(C.TRACK_TYPE_VIDEO).build()
                    })
                    val seen = mutableSetOf<Int>()
                    for (group in tracks.groups.filter { it.type == C.TRACK_TYPE_VIDEO }) {
                        for (i in 0 until group.length) {
                            val height = group.getTrackFormat(i).height
                            if (height > 0 && group.isTrackSupported(i) && seen.add(height))
                                add("${height}p" to { selectTrack(group, i) })
                        }
                    }
                }
                "Audio & subtitles" -> for (type in listOf(C.TRACK_TYPE_AUDIO, C.TRACK_TYPE_TEXT)) {
                    if (type == C.TRACK_TYPE_TEXT) add("Subtitles   ·   Off" to {
                        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()
                    })
                    for (group in tracks.groups.filter { it.type == type }) {
                        if (group.length == 0 || !group.isTrackSupported(0)) continue
                        val fmt = group.getTrackFormat(0)
                        val label = fmt.label ?: fmt.language ?: "Default"
                        val prefix = if (type == C.TRACK_TYPE_AUDIO) "Audio" else "Subtitles"
                        add((if (group.isSelected) "✓   " else "") + "$prefix   ·   $label" to { selectTrack(group, 0) })
                    }
                }
            }
        }
    } }
    LaunchedEffect(player) {
        while (true) {
            if (pendingSeek == null) positionMs = player.currentPosition.coerceAtLeast(0L)
            durationMs = player.duration.coerceAtLeast(0L)
            delay(if (showControls) 450 else 1000)
        }
    }
    // Coalesce held arrows before asking the HLS player to fetch another segment.
    LaunchedEffect(pendingSeek, seeking) {
        val target = pendingSeek ?: return@LaunchedEffect
        if (seeking) delay(120)
        player.seekTo(target)
        pendingSeek = null
        seekGeneration++
    }
    LaunchedEffect(timer, showControls, menu, isPlaying, isBuffering) {
        if (showControls && menu.isEmpty() && isPlaying && !isBuffering) {
            delay(5000)
            showControls = false
            seeking = false
            selected = 0
        }
    }
    LaunchedEffect(Unit) { playBtnFocus.requestFocus() }
    fun back() {
        timer++
        when {
            menu.isNotEmpty() -> menu = ""
            credits -> creditsDismissed = true
            seeking -> seeking = false
            showControls && isPlaying && errorMsg == null -> showControls = false
            else -> onBack()
        }
    }
    BackHandler { back() }
    fun seek(delta: Long) {
        if (player.duration <= 0) return
        positionMs = ((pendingSeek ?: player.currentPosition) + delta).coerceIn(0L, player.duration)
        if (seeking) pendingSeek = positionMs else {
            pendingSeek = null
            player.seekTo(positionMs)
            seekGeneration++
        }
    }
    fun toggle() {
        if (player.playbackState == Player.STATE_ENDED) player.seekTo(0)
        isPlaying = !isPlaying
        player.playWhenReady = isPlaying
    }
    fun remote(event: KeyEvent): Boolean {
        val code = event.keyCode
        val ok = code == KeyEvent.KEYCODE_DPAD_CENTER || code == KeyEvent.KEYCODE_ENTER || code == KeyEvent.KEYCODE_NUMPAD_ENTER
        val direction = when (code) {
            KeyEvent.KEYCODE_DPAD_LEFT -> -1
            KeyEvent.KEYCODE_DPAD_RIGHT -> 1
            else -> 0
        }
        val vertical = when (code) {
            KeyEvent.KEYCODE_DPAD_UP -> -1
            KeyEvent.KEYCODE_DPAD_DOWN -> 1
            else -> 0
        }
        val media = code in listOf(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY,
            KeyEvent.KEYCODE_MEDIA_PAUSE, KeyEvent.KEYCODE_MEDIA_REWIND, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD)
        if (!ok && direction == 0 && vertical == 0 && !media) return false
        if (event.action != KeyEvent.ACTION_DOWN || (event.repeatCount > 0 && (ok || media))) return true
        timer++
        if (errorMsg != null) {
            if (ok) onBack()
            return true
        }
        if (media) {
            when (code) {
                KeyEvent.KEYCODE_MEDIA_REWIND -> seek(-10000)
                KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> seek(10000)
                KeyEvent.KEYCODE_MEDIA_PLAY -> if (!isPlaying) toggle()
                KeyEvent.KEYCODE_MEDIA_PAUSE -> if (isPlaying) toggle()
                else -> toggle()
            }
            showControls = true
        } else if (menu.isNotEmpty()) {
            if (direction < 0) menu = ""
            else if (choices.isNotEmpty()) {
                cursor = (cursor + vertical).coerceIn(0, choices.lastIndex)
                if (ok) {
                    choices[cursor].second()
                    menu = ""
                }
            }
        } else if (credits) {
            creditsChoice = (creditsChoice + direction).coerceIn(0, 1)
            if (ok && creditsChoice == 1 && next != null) onEpisode(next)
            else if (ok || vertical != 0) { creditsDismissed = true; showControls = vertical != 0 }
        } else if (!showControls) {
            showControls = true
            selected = 0
            seeking = direction != 0 || vertical < 0
            if (direction != 0) seek(direction * 10000L)
            if (ok) toggle()
        } else if (seeking) {
            if (direction != 0) seek(direction * if (event.repeatCount > 6) 30000L else 10000L)
            if (vertical > 0 || ok) seeking = false
        } else {
            if (vertical < 0) seeking = true
            if (vertical > 0) showControls = false
            selected = (selected + direction).coerceIn(0, actions.lastIndex)
            val current = actions[selected].first
            if (ok) when (current) {
                "Play", "Pause" -> toggle()
                "Back 10 seconds" -> seek(-10000)
                "Forward 10 seconds" -> seek(10000)
                "Next episode" -> next?.let(onEpisode)
                "Back" -> onBack()
                else -> {
                    cursor = when (current) {
                        "Speed" -> speeds.indexOf(speed).coerceAtLeast(0)
                        "Episodes" -> index.coerceAtLeast(0)
                        else -> 0
                    }
                    menu = current
                }
            }
        }
        return true
    }
    Box(Modifier.fillMaxSize().background(Color.Black).focusRequester(playBtnFocus)
        .onPreviewKeyEvent { remote(it.nativeKeyEvent) }.focusable()) {
        AndroidView(factory = { ctx ->
            PlayerView(ctx).apply {
                this.player = player
                videoSurface = videoSurfaceView as? SurfaceView
                useController = false
                isFocusable = false
                descendantFocusability = android.view.ViewGroup.FOCUS_BLOCK_DESCENDANTS
                keepScreenOn = true
            }
        }, modifier = Modifier.fillMaxSize())
        val currentEpisode = episodes.getOrNull(index)
        val previewVisible = showControls && menu.isEmpty() && errorMsg == null &&
            (seeking || (currentEpisode != null && (action == "Next episode" || action == "Episodes")))
        if (isBuffering && !seeking && errorMsg == null)
            CircularProgressIndicator(color = Color(0xFFE50914), modifier = Modifier.align(Alignment.Center).size(44.dp))
        if (errorMsg != null) {
            Text("Playback unavailable   ·   Press OK to go back", color = Color.White, fontSize = 20.sp,
                modifier = Modifier.align(Alignment.Center).background(Color.Black).padding(24.dp))
        } else if (credits) {
            Row(Modifier.align(Alignment.BottomEnd).padding(36.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                listOf(R.drawable.kv_credits_watch_credits, R.drawable.kv_credits_next_episode).forEachIndexed { i, id ->
                    Image(painterResource(id), if (i == 0) "Watch credits" else "Next episode",
                        Modifier.height(46.dp).border(3.dp, if (creditsChoice == i) Color.White else Color.Transparent))
                }
            }
        } else if (showControls && menu.isEmpty()) {
            val title = if (index >= 0 && detail?.title == fallbackTitle)
                "$fallbackTitle  •  E${episodes[index].ep}  ${episodes[index].title}"
            else fallbackTitle.ifBlank { stream?.title.orEmpty() }
            Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth()
                .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xDA000000), Color(0xFA000000))))
                .padding(start = 42.dp, end = 42.dp, top = 70.dp, bottom = 24.dp)) {
                Text(title, modifier = Modifier.padding(end = if (previewVisible) 207.dp else 0.dp),
                    color = Color.White, fontWeight = FontWeight.Bold, fontSize = 25.sp,
                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    detail?.let { d ->
                        if (d.match.isNotBlank()) Text(d.match, color = Color(0xFF55E68D), fontSize = 14.sp, fontWeight = FontWeight.Bold)
                        Text(listOf(d.year, d.ua, episodes.getOrNull(index)?.runtime ?: d.runtime).filter { it.isNotBlank() }.joinToString("    "),
                            color = Color.White, fontSize = 14.sp)
                    }
                }
                Row(Modifier.padding(vertical = 17.dp), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    Text(fmtTime(positionMs), color = Color.White, fontSize = 14.sp)
                    val pct = (positionMs.toFloat() / durationMs.coerceAtLeast(1)).coerceIn(0f, 1f)
                    androidx.compose.foundation.Canvas(Modifier.weight(1f).height(16.dp)) {
                        val y = size.height / 2
                        val x = size.width * pct
                        val width = if (seeking) 6.dp.toPx() else 4.dp.toPx()
                        drawLine(Color(0x88FFFFFF), androidx.compose.ui.geometry.Offset(0f, y),
                            androidx.compose.ui.geometry.Offset(size.width, y), width)
                        drawLine(Color(0xFFE50914), androidx.compose.ui.geometry.Offset(0f, y),
                            androidx.compose.ui.geometry.Offset(x, y), width)
                        drawCircle(if (seeking) Color.White else Color(0xFFE50914),
                            if (seeking) 9.dp.toPx() else 5.dp.toPx(), androidx.compose.ui.geometry.Offset(x, y))
                    }
                    Text("-" + fmtTime(durationMs - positionMs), color = Color.White, fontSize = 14.sp)
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    actions.forEachIndexed { i, (name, icon) ->
                        if (i == 3) {
                            Text(if (seeking) "←   Seek 10s   →" else action,
                                modifier = Modifier.weight(1f).padding(horizontal = 12.dp),
                                color = Color.White, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                        }
                        val active = !seeking && selected == i
                        Icon(painterResource(icon), name, tint = if (active) Color.Black else Color.White,
                            modifier = Modifier.size(48.dp).background(if (active) Color.White else Color.Transparent,
                                CircleShape).padding(11.dp))
                    }
                }
            }
        }
        if (previewVisible && seeking) {
            BoxWithConstraints(Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(bottom = 206.dp)) {
                val progress = (positionMs.toFloat() / durationMs.coerceAtLeast(1)).coerceIn(0f, 1f)
                val left = (91.dp + (maxWidth - 182.dp) * progress - 91.dp)
                    .coerceIn(16.dp, (maxWidth - 198.dp).coerceAtLeast(16.dp))
                SeekFrame(videoSurface, positionMs, seekGeneration, pendingSeek != null || isBuffering,
                    Modifier.offset(x = left))
            }
        } else if (previewVisible && currentEpisode != null) {
            val preview = if (action == "Next episode") next ?: currentEpisode else currentEpisode
            Column(Modifier.align(Alignment.BottomEnd).padding(end = 42.dp, bottom = 138.dp)
                .width(195.dp).glassPanel().padding(8.dp)) {
                EpisodeStill(preview, Modifier.fillMaxWidth())
                Spacer(Modifier.height(6.dp))
                Text("E${preview.ep}   ${preview.title}", fontSize = 14.sp, fontWeight = FontWeight.Bold,
                    color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        if (menu.isNotEmpty()) {
            val episodeMenu = menu == "Episodes"
            Column(Modifier.align(Alignment.CenterEnd).fillMaxHeight().width(if (episodeMenu) 424.dp else 354.dp)
                .enterPanel().glassPanel().padding(28.dp), verticalArrangement = Arrangement.Center) {
                Text(menu, fontWeight = FontWeight.Bold, color = Color.White, fontSize = 24.sp)
                Spacer(Modifier.height(18.dp))
                val count = if (episodeMenu) 5 else 7
                val start = (cursor - count / 2).coerceIn(0, (choices.size - count).coerceAtLeast(0))
                choices.drop(start).take(count).forEachIndexed { i, option ->
                    val active = start + i == cursor
                    val color = if (active) Color.Black else Color.White
                    Row(Modifier.fillMaxWidth().background(
                        if (active) Color.White else Color.Transparent, RoundedCornerShape(10.dp))
                        .padding(if (episodeMenu) 8.dp else 13.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (episodeMenu) {
                            EpisodeStill(episodes[start + i], Modifier.width(103.dp))
                            Spacer(Modifier.width(12.dp))
                        }
                        Column(Modifier.weight(1f)) {
                            Text(option.first, color = color, fontSize = 16.sp,
                                maxLines = if (episodeMenu) 2 else 1,
                                overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.Bold)
                            if (episodeMenu) Text(episodes[start + i].runtime,
                                color = color.copy(alpha = .8f), fontSize = 13.sp)
                        }
                    }
                }
                Spacer(Modifier.height(16.dp))
                Text("↑ ↓  Choose      OK  Select      ←  Close", color = Color.LightGray, fontSize = 13.sp)
            }
        }
    }
}

// Read only the current, already-decoded video surface. Never capture overlays or start a second decoder.
private suspend fun readVideoFrame(surface: SurfaceView): Bitmap? = suspendCancellableCoroutine { result ->
    if (!surface.holder.surface.isValid) {
        result.resume(null)
        return@suspendCancellableCoroutine
    }
    val bitmap = Bitmap.createBitmap(288, 162, Bitmap.Config.ARGB_8888)
    try {
        PixelCopy.request(surface, bitmap, { status ->
            if (result.isActive) result.resume(bitmap.takeIf { status == PixelCopy.SUCCESS })
        }, Handler(Looper.getMainLooper()))
    } catch (_: IllegalArgumentException) {
        result.resume(null)
    }
}

@Composable
private fun SeekFrame(surface: SurfaceView?, time: Long, generation: Int, waiting: Boolean, modifier: Modifier) {
    var frame by remember(surface, generation, waiting) { mutableStateOf<Bitmap?>(null) }
    var unavailable by remember(surface, generation, waiting) { mutableStateOf(false) }
    // No per-frame work while watching. Sample at most once per displayed second on the timeline.
    LaunchedEffect(surface, generation, waiting, time / 1000) {
        if (waiting || surface == null) return@LaunchedEffect
        delay(85)
        val image = readVideoFrame(surface) ?: run { delay(160); readVideoFrame(surface) }
        unavailable = image == null
        frame = image
    }
    Column(modifier.width(182.dp).glassPanel().padding(5.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        val image = frame
        if (!unavailable && surface != null) {
            Box(Modifier.fillMaxWidth().aspectRatio(16f / 9).clip(RoundedCornerShape(8.dp))
                .background(Color.Black), contentAlignment = Alignment.Center) {
                if (image != null) Image(image.asImageBitmap(), "Video at ${fmtTime(time)}", Modifier.fillMaxSize())
                else CircularProgressIndicator(Modifier.size(18.dp), color = Color.White, strokeWidth = 2.dp)
            }
        }
        Text(fmtTime(time), color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(vertical = 3.dp))
    }
}

private fun fmtTime(ms: Long): String {
    val total = (ms / 1000).coerceAtLeast(0)
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = total % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}
