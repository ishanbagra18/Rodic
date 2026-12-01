export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'RFI Workflow & Layer-wise Progress Monitoring API',
    version: '1.0.0',
    description:
      'REST API for road-construction Requests for Inspection (RFIs) across sequential pavement layers (Embankment -> Subgrade -> GSB -> WMM -> DBM -> BC), chainage interval math, curing-time enforcement, and progress reporting.',
  },
  servers: [{ url: '/api/v1' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/health': {
      get: { summary: 'Health check', security: [], responses: { 200: { description: 'OK' } } },
    },
    '/auth/login': {
      post: { summary: 'Login with email & password', security: [], responses: { 200: { description: 'JWT token + user' } } },
    },
    '/packages': {
      get: { summary: 'List packages accessible to user', responses: { 200: { description: 'Package list' } } },
    },
    '/packages/{id}/progress': {
      get: {
        summary: 'Layer-wise km done (supports ?asOn=YYYY-MM-DD)',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'asOn', in: 'query', schema: { type: 'string', format: 'date' } },
        ],
        responses: { 200: { description: 'Progress summary' } },
      },
    },
    '/packages/{id}/strip': {
      get: {
        summary: 'Pavement strip segments (supports ?asOn=YYYY-MM-DD)',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'asOn', in: 'query', schema: { type: 'string', format: 'date' } },
        ],
        responses: { 200: { description: 'Strip segments' } },
      },
    },
    '/packages/{id}/reports/weekly': {
      get: {
        summary: 'Generate Weekly Progress PDF report',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'weekEnding', in: 'query', schema: { type: 'string', format: 'date' } },
        ],
        responses: { 200: { description: 'PDF stream' } },
      },
    },
    '/rfis': {
      get: { summary: 'List RFIs with filters', responses: { 200: { description: 'RFI list' } } },
      post: { summary: 'Create Draft RFI (Contractor)', responses: { 201: { description: 'Created RFI' } } },
    },
    '/rfis/export/excel': {
      get: { summary: 'Export RFI register as .xlsx', responses: { 200: { description: 'Excel workbook' } } },
    },
    '/rfis/{id}/submit': {
      post: { summary: 'Submit RFI (enforces layer-below & curing time)', responses: { 200: { description: 'Submitted' }, 422: { description: 'Layer or curing violation' } } },
    },
    '/rfis/{id}/approve': {
      post: { summary: 'Approve RFI (optimistic lock via version)', responses: { 200: { description: 'Approved' }, 409: { description: 'Concurrent modification' } } },
    },
    '/rfis/{id}/partly-approve': {
      post: { summary: 'Partly approve sub-stretch & create Draft revision(s)', responses: { 200: { description: 'Partly approved' } } },
    },
    '/rfis/{id}/attachments': {
      get: { summary: 'List RFI attachments', responses: { 200: { description: 'Attachment list' } } },
      post: { summary: 'Upload photo/PDF attachment', responses: { 201: { description: 'Uploaded' } } },
    },
    '/notifications': {
      get: { summary: 'List user notifications', responses: { 200: { description: 'Notifications' } } },
    },
    '/events': {
      get: { summary: 'SSE stream for live RFI updates', responses: { 200: { description: 'text/event-stream' } } },
    },
    '/audit': {
      get: { summary: 'Query immutable audit log (Admin, supports ?format=csv)', responses: { 200: { description: 'Audit entries' } } },
    },
    '/dev/clock': {
      get: { summary: 'Get dev clock status', responses: { 200: { description: 'Clock state' } } },
      post: { summary: 'Shift or reset dev clock (Admin)', responses: { 200: { description: 'Clock state' } } },
    },
    '/dev/reset-demo': {
      post: { summary: 'Wipe and re-seed demo data (Admin)', responses: { 200: { description: 'Reset OK' } } },
    },
  },
};

