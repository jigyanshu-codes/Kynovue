package bond.kynovue.plus

import androidx.annotation.DrawableRes
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.*
import androidx.compose.ui.unit.dp

internal val ActionShape = RoundedCornerShape(11.dp)
internal val PanelShape = RoundedCornerShape(18.dp)
internal val ActionHeight = 48.dp
private val Sans = FontFamily(
    Font(R.font.netflix_sans_300, FontWeight.Light),
    Font(R.font.netflix_sans_400, FontWeight.Normal),
    Font(R.font.netflix_sans_500, FontWeight.Medium),
    Font(R.font.netflix_sans_700, FontWeight.Bold),
    Font(R.font.netflix_sans_900, FontWeight.Black)
)
internal val PhoneType = Typography().run {
    copy(bodyLarge=bodyLarge.copy(fontFamily=Sans), bodyMedium=bodyMedium.copy(fontFamily=Sans),
        bodySmall=bodySmall.copy(fontFamily=Sans), labelLarge=labelLarge.copy(fontFamily=Sans),
        labelMedium=labelMedium.copy(fontFamily=Sans), labelSmall=labelSmall.copy(fontFamily=Sans),
        titleLarge=titleLarge.copy(fontFamily=Sans), titleMedium=titleMedium.copy(fontFamily=Sans),
        titleSmall=titleSmall.copy(fontFamily=Sans), headlineSmall=headlineSmall.copy(fontFamily=Sans))
}

// Same two translucent stops as the TV panels. No per-frame backdrop blur.
internal fun Modifier.glass(panel:Boolean = false): Modifier {
    val shape = if(panel) PanelShape else ActionShape
    val stops = if(panel) listOf(Color(0xE22B2B34),Color(0xEB0D0D14))
        else listOf(Color(0xA5404049),Color(0xB218181F))
    return clip(shape).background(Brush.linearGradient(stops))
        .border(1.dp,Color(0x33FFFFFF),shape)
}

@Composable
internal fun Glyph(@DrawableRes icon:Int, contentDescription:String? = null,
                   modifier:Modifier = Modifier.size(22.dp), tint:Color = LocalContentColor.current) {
    Icon(painterResource(icon),contentDescription,modifier,tint)
}

@Composable
internal fun PrimaryAction(onClick:()->Unit, modifier:Modifier=Modifier, enabled:Boolean=true,
    colors:ButtonColors=ButtonDefaults.buttonColors(contentColor=Color.White),
    content:@Composable RowScope.()->Unit) {
    Button(onClick,modifier.heightIn(min=ActionHeight),enabled=enabled,shape=ActionShape,
        colors=colors,contentPadding=PaddingValues(horizontal=12.dp,vertical=6.dp),content=content)
}

@Composable
internal fun GlassAction(onClick:()->Unit, modifier:Modifier=Modifier, enabled:Boolean=true,
    content:@Composable RowScope.()->Unit) {
    Button(onClick,modifier.heightIn(min=ActionHeight).glass(),enabled=enabled,shape=ActionShape,
        colors=ButtonDefaults.buttonColors(containerColor=Color.Transparent,contentColor=Color.White),
        contentPadding=PaddingValues(horizontal=12.dp,vertical=6.dp),content=content)
}
