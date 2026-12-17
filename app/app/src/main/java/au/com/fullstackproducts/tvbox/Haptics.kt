package au.com.fullstackproducts.tvbox

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator

/** Short buzzes so the remote can be used without looking at it. */
class Haptics(context: Context) {

    private val vibrator = context.getSystemService(Vibrator::class.java)

    /** A light tick: scrolling, a hold starting. */
    fun tick() = play(VibrationEffect.EFFECT_TICK, 8)

    /** A tap that did something. */
    fun click() = play(VibrationEffect.EFFECT_CLICK, 16)

    /** A hold that went through. */
    fun heavy() = play(VibrationEffect.EFFECT_HEAVY_CLICK, 32)

    private var notch = -1
    private var ticked = 0L

    /**
     * A slider under a finger: one tick each time it passes a notch, so it feels
     * like it moves in small steps, and a firmer one when it reaches either end.
     * size is how many steps of the slider make one notch.
     */
    fun slide(value: Int, max: Int, size: Int = 1) {
        val at = value / size
        if (at == notch) return
        notch = at
        val now = android.os.SystemClock.uptimeMillis()
        if (value == 0 || value == max) { ticked = now; return click() }
        if (now - ticked < 18) return   // a fast drag: the motor cannot keep up with every notch
        ticked = now
        tick()
    }

    private fun play(effect: Int, fallbackMs: Long) {
        val v = vibrator ?: return
        if (!v.hasVibrator()) return
        if (Build.VERSION.SDK_INT >= 29) v.vibrate(VibrationEffect.createPredefined(effect))
        else v.vibrate(VibrationEffect.createOneShot(fallbackMs, VibrationEffect.DEFAULT_AMPLITUDE))
    }
}
