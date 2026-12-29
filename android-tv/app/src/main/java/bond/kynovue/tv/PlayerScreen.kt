package bond.kynovue.tv

import android.net.Uri
import android.view.KeyEvent
import androidx.annotation.OptIn
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Audiotrack
import androidx.compose.material.icons.rounded.Forward10
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Replay10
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
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.ui.PlayerView
import androidx.tv.material3.Border
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.Surface
import kotlinx.coroutines.delay

@OptIn(UnstableApi::class, ExperimentalTvMaterial3Api::class)
@Composable
fun PlayerScreen(playId: String, fallbackTitle: String = "", onBack: () -> Unit) {
    val context = LocalContext.current
    var stream by remember { mutableStateOf<KvStream?>(null) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var showControls by remember { mutableStateOf(true) }
    var showAudioDialog by remember { mutableStateOf(false) }
    var isPlaying by remember { mutableStateOf(true) }
    var isBuffering by remember { mutableStateOf(true) }
    var positionMs by remember { mutableLongStateOf(0L) }
    var durationMs by remember { mutableLongStateOf(0L) }
    var audioTracks by remember { mutableStateOf<List<Pair<String, Tracks.Group>>>(emptyList()) }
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
            }
            override fun onIsPlayingChanged(playing: Boolean) {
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
            val subConfigs = s.subtitles.take(8).map { sub ->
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
            player.playWhenReady = true
        } catch (t: Throwable) {
            errorMsg = t.message ?: "Playback failed"
            isBuffering = false
        }
    }

    LaunchedEffect(player) {
        while (true) {
            positionMs = player.currentPosition.coerceAtLeast(0L)
            durationMs = player.duration.coerceAtLeast(0L)
            val found = mutableListOf<Pair<String, Tracks.Group>>()
            for (group in player.currentTracks.groups) {
                if (group.type == C.TRACK_TYPE_AUDIO && group.length > 0) {
                    val fmt = group.getTrackFormat(0)
                    val label = fmt.label ?: fmt.language ?: "Audio ${found.size + 1}"
                    found.add(label to group)
                }
            }
            if (found.isNotEmpty()) audioTracks = found
            delay(500)
        }
    }

    LaunchedEffect(stream != null) {
        if (stream != null && showControls && !showAudioDialog) {
            delay(100)
            runCatching { playBtnFocus.requestFocus() }
        }
    }

    LaunchedEffect(showControls, showAudioDialog, isPlaying) {
        if (showControls && !showAudioDialog && isPlaying) {
            delay(5000)
            showControls = false
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .focusable()
            .onPreviewKeyEvent { ev ->
                if (ev.nativeKeyEvent.action != KeyEvent.ACTION_DOWN) return@onPreviewKeyEvent false
                val code = ev.nativeKeyEvent.keyCode

                if (code == KeyEvent.KEYCODE_BACK) {
                    if (showAudioDialog) {
                        showAudioDialog = false
                        return@onPreviewKeyEvent true
                    }
                    onBack()
                    return@onPreviewKeyEvent true
                }

                // When controls are hidden, D-pad acts as direct remote playback shortcuts
                if (!showControls && !showAudioDialog) {
                    showControls = true
                    when (code) {
                        KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> {
                            if (player.isPlaying) player.pause() else player.play()
                            return@onPreviewKeyEvent true
                        }
                        KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> {
                            player.seekTo((player.currentPosition - 10_000L).coerceAtLeast(0L))
                            return@onPreviewKeyEvent true
                        }
                        KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> {
                            player.seekTo((player.currentPosition + 10_000L).coerceAtMost(player.duration.coerceAtLeast(0L)))
                            return@onPreviewKeyEvent true
                        }
                    }
                }
                false
            }
    ) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    this.player = player
                    useController = false
                    keepScreenOn = true
                }
            },
            modifier = Modifier.fillMaxSize()
        )

        if (isBuffering && errorMsg == null) {
            CircularProgressIndicator(
                color = Color(0xFFE50914),
                strokeWidth = 3.5.dp,
                modifier = Modifier.align(Alignment.Center).size(52.dp)
            )
        }

        errorMsg?.let { msg ->
            Column(
                modifier = Modifier.align(Alignment.Center),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                Text("Could not play: $msg", color = Color.White, fontSize = 18.sp)
                TvActionButton(label = "Go Back", primary = true, onClick = onBack)
            }
        }

        if (showControls && stream != null) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .align(Alignment.BottomCenter)
                    .background(
                        Brush.verticalGradient(listOf(Color.Transparent, Color(0x8809090B), Color(0xF009090B)))
                    )
                    .padding(horizontal = 44.dp, vertical = 28.dp)
            ) {
                Column(modifier = Modifier.fillMaxWidth()) {
                    Text(
                        text = stream?.title?.ifBlank { fallbackTitle } ?: fallbackTitle,
                        color = Color.White,
                        fontSize = 22.sp,
                        fontWeight = FontWeight.Bold
                    )
                    Spacer(Modifier.height(12.dp))
                    val pct = if (durationMs > 0) (positionMs.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f) else 0f
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(16.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(4.dp)
                                .background(Color(0x55FFFFFF), RoundedCornerShape(2.dp))
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth(pct)
                                    .fillMaxHeight()
                                    .background(Color(0xFFE50914), RoundedCornerShape(2.dp))
                            )
                        }
                        Text(
                            text = if (durationMs > 0) "-${fmtTime((durationMs - positionMs).coerceAtLeast(0L))}" else fmtTime(positionMs),
                            color = Color(0xFFF0F0F0),
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Medium
                        )
                    }
                    Spacer(Modifier.height(16.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        TvActionButton(
                            label = if (isPlaying) "Pause" else "Play",
                            primary = true,
                            icon = if (isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                            onClick = { if (player.isPlaying) player.pause() else player.play() },
                            modifier = Modifier.focusRequester(playBtnFocus)
                        )
                        TvActionButton(
                            label = "-10s",
                            icon = Icons.Rounded.Replay10,
                            onClick = { player.seekTo((player.currentPosition - 10_000L).coerceAtLeast(0L)) }
                        )
                        TvActionButton(
                            label = "+10s",
                            icon = Icons.Rounded.Forward10,
                            onClick = { player.seekTo((player.currentPosition + 10_000L).coerceAtMost(player.duration.coerceAtLeast(0L))) }
                        )
                        Spacer(Modifier.weight(1f))
                        if (audioTracks.size > 1) {
                            TvActionButton(
                                label = "Audio (${audioTracks.size})",
                                icon = Icons.Rounded.Audiotrack,
                                onClick = { showAudioDialog = !showAudioDialog }
                            )
                        }
                        TvActionButton(label = "Back", icon = Icons.Rounded.ArrowBack, onClick = onBack)
                    }
                }
            }
        }

        if (showAudioDialog && audioTracks.isNotEmpty()) {
            Column(
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .padding(end = 48.dp)
                    .width(290.dp)
                    .background(Color(0xF218181C), RoundedCornerShape(10.dp))
                    .padding(20.dp)
            ) {
                Text("Audio Language", color = Color.White, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(12.dp))
                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    itemsIndexed(audioTracks) { _, (label, group) ->
                        Surface(
                            onClick = {
                                player.trackSelectionParameters = player.trackSelectionParameters
                                    .buildUpon()
                                    .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, 0))
                                    .build()
                                showAudioDialog = false
                            },
                            shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(6.dp)),
                            colors = ClickableSurfaceDefaults.colors(
                                containerColor = Color(0x28FFFFFF),
                                focusedContainerColor = Color.White,
                                focusedContentColor = Color.Black
                            ),
                            border = ClickableSurfaceDefaults.border(
                                focusedBorder = Border(BorderStroke(2.dp, Color(0xFFE50914)), shape = RoundedCornerShape(6.dp))
                            ),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(label, fontSize = 15.sp, fontWeight = FontWeight.Medium, modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp))
                        }
                    }
                }
            }
        }
    }
}

private fun fmtTime(ms: Long): String {
    val total = (ms / 1000).coerceAtLeast(0)
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = total % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}
