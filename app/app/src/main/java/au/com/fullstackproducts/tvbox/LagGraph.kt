package au.com.fullstackproducts.tvbox

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.util.AttributeSet
import android.view.View

/** The last minute of delay between phone and box, one bar for each measurement. */
class LagGraph @JvmOverloads constructor(context: Context, attrs: AttributeSet? = null) : View(context, attrs) {

    var samples: List<Long> = emptyList()
        set(value) { field = value; invalidate() }

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val line = Paint().apply { color = context.getColor(R.color.line); strokeWidth = resources.displayMetrics.density }

    override fun onDraw(canvas: Canvas) {
        val h = height.toFloat()
        canvas.drawLine(0f, h - 1, width.toFloat(), h - 1, line)
        if (samples.isEmpty()) return
        // the top of the graph is 100 ms, or the worst measurement if that is more
        val top = maxOf(100L, samples.max()).toFloat()
        val step = width.toFloat() / SLOTS
        val gap = step * 0.25f
        samples.takeLast(SLOTS).forEachIndexed { i, ms ->
            paint.color = context.getColor(if (ms < 60) R.color.elec else if (ms < 150) R.color.spark else R.color.mech)
            val bar = maxOf(2f, h * ms / top)
            canvas.drawRoundRect(i * step + gap / 2, h - bar, (i + 1) * step - gap / 2, h, gap, gap, paint)
        }
    }

    companion object { const val SLOTS = 30 }
}
