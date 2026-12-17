package au.com.fullstackproducts.tvbox

import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.drawable.Drawable

/** The Wi-Fi fan: a dot and three arcs. As many arcs are lit as the signal is strong, the rest are faint. */
class SignalDrawable(signal: Int, private val color: Int) : Drawable() {

    private val lit = when {
        signal >= 67 -> 3
        signal >= 40 -> 2
        signal >= 15 -> 1
        else -> 0
    }
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeCap = Paint.Cap.ROUND }
    private val box = RectF()

    override fun draw(canvas: Canvas) {
        val w = bounds.width().toFloat()
        val h = bounds.height().toFloat()
        val line = h * 0.12f
        val x = bounds.left + w / 2
        val y = bounds.top + h * 0.86f          // where the dot sits, and the arcs are centred
        paint.color = color
        paint.alpha = 255
        paint.style = Paint.Style.FILL
        canvas.drawCircle(x, y, line * 0.8f, paint)
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = line
        for (arc in 1..3) {
            val r = h * 0.26f * arc
            paint.alpha = if (arc <= lit) 255 else 60
            box.set(x - r, y - r, x + r, y + r)
            canvas.drawArc(box, 225f, 90f, false, paint)
        }
    }

    override fun setAlpha(alpha: Int) {}
    override fun setColorFilter(filter: ColorFilter?) {}
    @Deprecated("Deprecated in Java")
    override fun getOpacity() = PixelFormat.TRANSLUCENT
}
