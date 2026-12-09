import http from 'node:http'
import { createApp } from './app'
import { startReportAggregator } from './jobs/reportAggregator'
import { initializeRealtimeServer } from './realtime/socket'
import { env } from './utils/env'
import { lockExistingBuckets } from './utils/fileStorage'

const app = createApp()
const server = http.createServer(app)

initializeRealtimeServer(server)
startReportAggregator()
// Older versions created these as public buckets; make them private even before the next upload.
void lockExistingBuckets(['art-receipts', 'wardrobe-continuity', 'actor-looks'])

server.listen(env.port, () => {
  console.log(`ProdSync backend listening on port ${env.port}`)
})
