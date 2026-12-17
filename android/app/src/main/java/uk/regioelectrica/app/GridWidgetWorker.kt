package uk.regioelectrica.app

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters

class GridWidgetWorker(
    context: Context,
    params: WorkerParameters,
) : Worker(context, params) {

    override fun doWork(): Result {
        val prev = GridTelemetryStore.loadTelemetry(applicationContext)
        val fresh = GridApiClient.fetchLiveTelemetry(prev)
        if (fresh != null) {
            GridTelemetryStore.saveTelemetry(applicationContext, fresh)
        }
        GridWidgetProvider.updateAllWidgets(applicationContext)
        return Result.success()
    }
}
