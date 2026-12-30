package bond.kynovue.plus

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Rect
import android.graphics.Shader
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import coil.compose.AsyncImage
import coil.request.ImageRequest
import coil.size.Scale
import coil.size.Size
import coil.transform.Transformation

internal const val DetailBase = 0xff101014.toInt()

// Coil runs this once per cached image, off the UI thread. Only one bitmap
// scrolls with the sheet, including on phones without Android 12 blur effects.
private object DetailBlend : Transformation {
    override val cacheKey = "detail-blend-v1"

    override suspend fun transform(input: Bitmap, size: Size): Bitmap {
        val width = input.width.coerceAtMost(1080)
        val height = width
        val photoHeight = (height * .64f).toInt().coerceAtLeast(1)
        val output = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(output)
        val paint = Paint(Paint.FILTER_BITMAP_FLAG)
        val scale = minOf(input.width.toFloat()/width, input.height.toFloat()/photoHeight)
        val w = (width * scale).toInt().coerceIn(1,input.width)
        val h = (photoHeight * scale).toInt().coerceIn(1,input.height)
        val x = (input.width-w)/2
        val y = (input.height-h)/2
        val crop = Rect(x,y,x+w,y+h)
        val frame = Rect(0,0,width,height)
        canvas.drawBitmap(input,crop,Rect(0,0,width,photoHeight),paint)

        // Fade the crisp crop into a low-frequency wash of the same artwork.
        paint.shader = LinearGradient(0f,height*.24f,0f,height*.63f,
            intArrayOf(0xff000000.toInt(),0xdc000000.toInt(),0x00000000),
            floatArrayOf(0f,.32f,1f),Shader.TileMode.CLAMP)
        paint.xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_IN)
        canvas.drawRect(frame,paint)
        paint.reset()
        paint.isFilterBitmap = true
        val sample = Bitmap.createBitmap(84,54,Bitmap.Config.ARGB_8888)
        Canvas(sample).drawBitmap(input,crop,Rect(0,0,84,54),paint)
        val soft = Bitmap.createScaledBitmap(sample,14,9,true)
        paint.xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_OVER)
        canvas.drawBitmap(soft,null,frame,paint)
        paint.reset()
        paint.shader = LinearGradient(0f,0f,0f,height.toFloat(),
            intArrayOf(0x25101014,0x00101014,0x15101014,0xac101014.toInt(),
                0xb9101014.toInt(),0xd9101014.toInt(),DetailBase),
            floatArrayOf(0f,.13f,.29f,.48f,.63f,.83f,1f),Shader.TileMode.CLAMP)
        canvas.drawRect(frame,paint)
        return output
    }
}

@Composable
internal fun DetailArtwork(url:String, modifier:Modifier) {
    val context = LocalContext.current
    val request = remember(url,context) {
        ImageRequest.Builder(context).data(url).size(1080,690).scale(Scale.FILL)
            .allowHardware(false).transformations(DetailBlend).crossfade(160).build()
    }
    AsyncImage(model=request,contentDescription=null,modifier=modifier,contentScale=ContentScale.FillBounds)
}
