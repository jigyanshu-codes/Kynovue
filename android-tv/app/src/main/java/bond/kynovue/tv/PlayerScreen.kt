package bond.kynovue.tv

import android.net.Uri
import android.view.KeyEvent
import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.ui.PlayerView
import kotlinx.coroutines.delay

@OptIn(UnstableApi::class)
@Composable
fun PlayerScreen(playId: String, onBack: () -> Unit) {
    val context = LocalContext.current
    var stream by remember { mutableStateOf<KvStream?>(null) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var showControls by remember { mutableStateOf(true) }
    var showAudioDialog by remember { mutableStateOf(false) }
    var isPlaying by remember { mutableStateOf(true) }
    var positionMs by remember { mutableLongStateOf(0L) }
    var durationMs by remember { mutableLongStateOf(0L) }
    var audioTracks by remember { mutableStateOf<List<Pair<String, Tracks.Group>>>(emptyList()) }

    val trackSelector = remember {
        DefaultTrackSelector(context).apply {
            // Prioritize Hindi audio automatically when available
            setParameters(
                buildUponParameters()
                    .setPreferredAudioLanguages("hi", "hin", "en", "eng")
                    .setPreferredTextLanguages("en", "hi")
            )
        }
    }

    val player = remember {
        ExoPlayer.Builder(context)
            .setTrackSelector(trackSelector)
            .build()
    }

    DisposableEffect(Unit) {
        onDispose { player.release() }
    }

    LaunchedEffect(playId) {
        errorMsg = null
        stream = null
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
        }
    }

    LaunchedEffect(player) {
        while (true) {
            isPlaying = player.isPlaying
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

    LaunchedEffect(showControls, showAudioDialog, isPlaying) {
        if (showControls && !showAudioDialog && isPlaying) {
            delay(4500)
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
                showControls = true
                when (ev.nativeKeyEvent.keyCode) {
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> {
                        if (!showAudioDialog) {
                            if (player.isPlaying) player.pause() else player.play()
                            return@onPreviewKeyEvent true
                        }
                    }
                    KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> {
                        if (!showAudioDialog) {
                            player.seekTo((player.currentPosition - 10_000L).coerceAtLeast(0L))
                            return@onPreviewKeyEvent true
                        }
                    }
                    KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> {
                        if (!showAudioDialog) {
                            player.seekTo((player.currentPosition + 10_000L).coerceAtMost(player.duration.coerceAtLeast(0L)))
                            return@onPreviewKeyEvent true
                        }
                    }
                    KeyEvent.KEYCODE_BACK -> {
                        if (showAudioDialog) {
                            showAudioDialog = false
                            return@onPreviewKeyEvent true
                        }
                        onBack()
                        return@onPreviewKeyEvent true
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

        if (stream == null && errorMsg == null) {
            CircularProgressIndicator(
                color = Color(0xFFE50914),
                modifier = Modifier.align(Alignment.Center).size(48.dp)
            )
        }

        errorMsg?.let { msg ->
            Column(
                modifier = Modifier.align(Alignment.Center),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text("Could not play: $msg", color = Color.White, fontSize = 18.sp)
                Spacer(Modifier.height(16.dp))
                Button(
                    onClick = onBack,
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFE50914))
                ) {
                    Text("Go Back", color = Color.White)
                }
            }
        }

        if (showControls && stream != null) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .align(Alignment.BottomCenter)
                    .background(
                        Brush.verticalGradient(listOf(Color.Transparent, Color(0xE609090B)))
                    )
                    .padding(horizontal = 42.dp, vertical = 28.dp)
            ) {
                Column(modifier = Modifier.fillMaxWidth()) {
                    Text(
                        text = stream?.title.orEmpty(),
                        color = Color.White,
                        fontSize = 22.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    Spacer(Modifier.height(10.dp))
                    val pct = if (durationMs > 0) (positionMs.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f) else 0f
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(5.dp)
                            .background(Color(0x55FFFFFF), RoundedCornerShape(3.dp))
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth(pct)
                                .fillMaxHeight()
                                .background(Color(0xFFE50914), RoundedCornerShape(3.dp))
                        )
                    }
                    Spacer(Modifier.height(12.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "${fmtTime(positionMs)} / ${fmtTime(durationMs)}",
                            color = Color(0xFFD4D4D8),
                            fontSize = 14.sp
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Button(
                                onClick = { if (player.isPlaying) player.pause() else player.play() },
                                colors = ButtonDefaults.buttonColors(containerColor = Color.White)
                            ) {
                                Text(if (isPlaying) "Pause" else "Play", color = Color.Black, fontWeight = FontWeight.Bold)
                            }
                            if (audioTracks.size > 1) {
                                Button(
                                    onClick = { showAudioDialog = !showAudioDialog },
                                    colors = ButtonDefaults.buttonColors(containerColor = Color(0x33FFFFFF))
                                ) {
                                    Text("Audio (${audioTracks.size})", color = Color.White)
                                }
                            }
                            Button(
                                onClick = onBack,
                                colors = ButtonDefaults.buttonColors(containerColor = Color(0x33FFFFFF))
                            ) {
                                Text("Back", color = Color.White)
                            }
                        }
                    }
                }
            }
        }

        if (showAudioDialog && audioTracks.isNotEmpty()) {
            Column(
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .padding(end = 48.dp)
                    .width(280.dp)
                    .background(Color(0xEE141418), RoundedCornerShape(12.dp))
                    .padding(18.dp)
            ) {
                Text("Audio Language", color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(10.dp))
                LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    itemsIndexed(audioTracks) { _, (label, group) ->
                        Button(
                            onClick = {
                                player.trackSelectionParameters = player.trackSelectionParameters
                                    .buildUpon()
                                    .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, 0))
                                    .build()
                                showAudioDialog = false
                            },
                            modifier = Modifier.fillMaxWidth(),
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0x28FFFFFF))
                        ) {
                            Text(label, color = Color.White)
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
