package au.com.fullstackproducts.tvbox

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import kotlin.math.abs
import kotlin.math.sign
import kotlin.math.sqrt

/**
 * Turns the phone's movement into pointer movement.
 *
 * The gyroscope says how fast the phone is turning around its own three axes.
 * Left and right is the turn around "up", which is found from gravity, so it
 * works whether the phone lies flat or is held upright. Up and down is the turn
 * around the phone's short axis.
 */
class Motion(context: Context, private val onMove: (dx: Float, dy: Float) -> Unit) : SensorEventListener {

    private val sensors = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val gyro: Sensor? = sensors.getDefaultSensor(Sensor.TYPE_GYROSCOPE)
    private val gravitySensor: Sensor? = sensors.getDefaultSensor(Sensor.TYPE_GRAVITY)
        ?: sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)

    private val gravity = floatArrayOf(0f, 0f, 9.8f)
    private var last = 0L

    /** While true the pointer stays put, so the hand can be brought back to the middle. */
    var paused = false

    /** How far the pointer goes for a given turn of the phone. 1 is the normal speed. */
    var speed = 1f

    /** From 0 to 1. Higher ignores more of the small movements of a hand, at the cost of a little lag. */
    var filter = 0.3f

    private var smoothYaw = 0f
    private var smoothPitch = 0f

    val available get() = gyro != null

    fun start() {
        last = 0
        smoothYaw = 0f
        smoothPitch = 0f
        sensors.registerListener(this, gyro, SensorManager.SENSOR_DELAY_GAME)
        sensors.registerListener(this, gravitySensor, SensorManager.SENSOR_DELAY_UI)
    }

    fun stop() = sensors.unregisterListener(this)

    override fun onSensorChanged(e: SensorEvent) {
        if (e.sensor.type != Sensor.TYPE_GYROSCOPE) {
            for (i in 0..2) gravity[i] = gravity[i] * 0.9f + e.values[i] * 0.1f
            return
        }
        val dt = if (last == 0L) 0f else ((e.timestamp - last) / 1e9f).coerceAtMost(0.05f)
        last = e.timestamp
        if (paused || dt == 0f) return

        val (wx, wy, wz) = e.values                        // radians a second
        val g = sqrt(gravity[0] * gravity[0] + gravity[1] * gravity[1] + gravity[2] * gravity[2]).coerceAtLeast(0.1f)
        val yaw = Math.toDegrees(((wx * gravity[0] + wy * gravity[1] + wz * gravity[2]) / g).toDouble()).toFloat()
        val pitch = Math.toDegrees(wx.toDouble()).toFloat()

        // smooth out the shake, then drop what is left below the "still" speed
        val keep = 1f - 0.8f * filter
        smoothYaw += (yaw - smoothYaw) * keep
        smoothPitch += (pitch - smoothPitch) * keep
        val still = STILL_MIN + (STILL_MAX - STILL_MIN) * filter
        val dx = pastStill(smoothYaw, still)
        val dy = pastStill(smoothPitch, still)
        if (dx != 0f || dy != 0f) onMove(-dx * dt * GAIN * speed, -dy * dt * GAIN * speed)
    }

    /** Takes the still speed off, so the pointer starts moving gently instead of jumping. */
    private fun pastStill(v: Float, still: Float) = if (abs(v) <= still) 0f else v - sign(v) * still

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}

    private companion object {
        const val GAIN = 34f      // pixels, on a screen 1920 wide, for each degree turned
        const val STILL_MIN = 0.2f    // degrees a second below which the phone counts as still, with the filter at 0
        const val STILL_MAX = 4f      // and with the filter at 1
    }
}
