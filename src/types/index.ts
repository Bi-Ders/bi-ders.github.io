export type Role = 'student' | 'teacher' | 'admin'

export type Profile = {
  id: string
  full_name: string | null
  username: string | null
  avatar_url: string | null
  bio: string | null
  school: string | null
  grade: string | null
  role: Role
  requested_teacher?: boolean
  study_seconds?: number
  current_streak?: number
  longest_streak?: number
  last_streak_date?: string | null
  daily_study_seconds?: number
  daily_study_date?: string | null
  is_banned?: boolean
  banned_until?: string | null
  ban_reason?: string | null
  created_at: string
  /** Yalnızca istemci tarafında veya yetkili RPC ile doldurulur (auth.users'tan) */
  email?: string | null
}

export type PublicProfileRecentQuiz = {
  id: string
  quiz_id: string
  quiz_title: string
  quiz_slug: string | null
  score: number
  total: number
  percentage: number
  duration_seconds: number | null
  created_at: string
}

export type PublicProfile = {
  id: string
  full_name: string | null
  avatar_url: string | null
  role: Role
  study_seconds: number
  current_streak: number
  longest_streak: number
  created_at: string
  quiz_count: number
  avg_score: number
  recent_quizzes: PublicProfileRecentQuiz[]
  email: string | null
  is_banned: boolean
  banned_until: string | null
  ban_reason: string | null
}

export type StudyProgressUpdate = {
  study_seconds: number
  daily_study_seconds?: number
  daily_study_date?: string | null
  current_streak?: number
  longest_streak?: number
  last_streak_date?: string | null
}

export type AuthorSummary = Pick<Profile, 'id' | 'full_name' | 'avatar_url' | 'role'>

export type Category = {
  id: string
  slug: string
  name: string
  description: string | null
  icon: string | null
  color: string | null
  sort_order: number
}

export type ContentType = 'lesson' | 'article' | 'video' | 'document'
export type ContentStatus = 'draft' | 'pending' | 'published' | 'archived'

export type Content = {
  id: string
  author_id: string
  category_id: string | null
  title: string
  slug: string
  summary: string | null
  body: string | null
  type: ContentType
  status: ContentStatus
  grade: string | null
  cover_url: string | null
  file_url: string | null
  video_url: string | null
  tags: string[]
  view_count: number
  download_count?: number
  published_at: string | null
  created_at: string
  author?: AuthorSummary | null
  category?: Category | null
}

export type ForumTopic = {
  id: string
  author_id: string
  category_id: string | null
  title: string
  body: string
  tags: string[]
  is_pinned: boolean
  is_locked: boolean
  is_solved: boolean
  reply_count: number
  view_count: number
  like_count?: number
  last_activity_at: string
  created_at: string
  /** Öğretmen silme talebi: dolu ise içerik gizlidir ve yönetici onayı bekler */
  is_hidden?: boolean
  deletion_requested_at?: string | null
  deletion_requested_by?: string | null
  author?: AuthorSummary | null
  category?: Category | null
}

export type ForumReply = {
  id: string
  topic_id: string
  author_id: string
  body: string
  is_accepted: boolean
  like_count?: number
  created_at: string
  is_hidden?: boolean
  deletion_requested_at?: string | null
  deletion_requested_by?: string | null
  author?: AuthorSummary | null
}

export type ForumItemType = 'topic' | 'reply'

/** Yönetici panelinde listelenen, öğretmen tarafından silinmesi talep edilmiş forum içeriği */
export type PendingForumItem = {
  type: ForumItemType
  id: string
  topic_id: string
  /** Konu için başlık; cevap için ait olduğu konunun başlığı */
  title: string
  body: string
  author: AuthorSummary | null
  deletion_requested_at: string
  requested_by: AuthorSummary | null
}

export type Difficulty = 'easy' | 'medium' | 'hard'

export type Quiz = {
  id: string
  author_id: string
  category_id: string | null
  title: string
  slug: string
  description: string | null
  grade: string | null
  difficulty: Difficulty
  time_limit_minutes: number | null
  is_published: boolean
  created_at: string
  question_count?: number
  author?: AuthorSummary | null
  category?: Category | null
}

export type QuizQuestion = {
  id: string
  quiz_id: string
  question: string
  image_url: string | null
  options: string[]
  sort_order: number
  /** Demo modunda anlık geri bildirim için sunulur; Supabase'te RLS gereği yalnızca submit_quiz() ile dönebilir. */
  correct_option?: number
  explanation?: string | null
}

export type QuizSubmissionDetail = {
  question_id: string
  selected: number | null
  correct_option: number
  is_correct: boolean
  explanation: string | null
}

export type QuizSubmissionResult = {
  result_id: string
  score: number
  total: number
  duration_seconds: number
  details: QuizSubmissionDetail[]
  saved: boolean
  current_streak?: number
  longest_streak?: number
  last_streak_date?: string | null
}

export type QuizResult = {
  id: string
  quiz_id: string
  user_id: string
  score: number
  total: number
  duration_seconds: number | null
  created_at: string
  quiz?: Pick<Quiz, 'id' | 'title' | 'slug'> | null
}

export type ModuleKey =
  | 'forum'
  | 'sunular'
  | 'ders-notlari'
  | 'etkinlikler'
  | 'testler'
  | 'yazililar'
  | 'sinavlar'
  | 'evraklar'

export type ResourceModuleKey = 'sunular' | 'ders-notlari' | 'yazililar' | 'sinavlar' | 'evraklar'

export type DocumentFormat = 'PDF' | 'PPTX' | 'DOCX'

export type ResourcePreviewSection = {
  heading: string
  content: string
  items?: string[]
}

export type ModuleResource = {
  id: string
  module: ResourceModuleKey
  title: string
  summary: string
  grade: string
  category_id: string | null
  category?: Category | null
  unit: string
  format: DocumentFormat
  file_size: string
  page_count: number
  download_count: number
  gradient: string
  file_url: string | null
  preview_sections: ResourcePreviewSection[]
  tags: string[]
  author?: AuthorSummary | null
  published_at: string
}

export type ActivityKind = 'game' | 'activity'
export type ActivityProvider = 'wordwall' | 'h5p' | 'html5'
export type Html5ActivityType = 'matching' | 'flashcards' | 'timeline' | 'memory' | 'sorting'

export type InteractiveActivity = {
  id: string
  title: string
  description: string
  kind: ActivityKind
  provider: ActivityProvider
  grade: string
  category_id: string | null
  category?: Category | null
  unit: string
  duration_minutes: number
  play_count: number
  gradient: string
  embed_url: string | null
  html5_type?: Html5ActivityType
  html5_payload?: Record<string, unknown>
  tags: string[]
  author?: AuthorSummary | null
  created_at: string
}

export type BookSamplePage = {
  pageNumber: number
  heading: string
  content: string
  highlights?: string[]
  tip?: string
}

export type BookPaymentProvider = 'shopier' | 'iyzico' | 'other'

export type Book = {
  id: string
  slug: string
  added_by: string | null
  category_id: string | null
  title: string
  author: string | null
  author_title?: string | null
  author_bio?: string | null
  publisher: string | null
  isbn: string | null
  description: string | null
  grade: string | null
  price?: number | null
  cover_url: string | null
  file_url: string | null
  external_url: string | null
  payment_provider?: BookPaymentProvider | null
  page_count: number | null
  published_year: number | null
  highlights?: string[]
  sample_pages?: BookSamplePage[]
  is_published: boolean
  created_at: string
  category?: Category | null
}

export type FavoriteItemType = 'content' | 'book' | 'quiz' | 'forum_topic'

export type Favorite = {
  id: string
  user_id: string
  item_type: FavoriteItemType
  item_id: string
  created_at: string
}

export type FavoriteResolved = Favorite & {
  title: string
  href: string
  subtitle?: string
}

export type MessageStatus = 'new' | 'read' | 'replied' | 'archived'

export type ContactMessage = {
  id: string
  user_id: string | null
  name: string
  email: string
  subject: string | null
  message: string
  status: MessageStatus
  created_at: string
}

export type ContactInput = Pick<ContactMessage, 'name' | 'email' | 'subject' | 'message'>

export type SearchResults = {
  contents: Content[]
  topics: ForumTopic[]
  quizzes: Quiz[]
  books: Book[]
}

export type AdminStats = {
  users: number
  contents: number
  topics: number
  quizzes: number
  activities: number
  books: number
  newMessages: number
  openReports: number
}

export type NotificationType = 'forum_reply' | 'comment_like' | 'system'

export type AppNotification = {
  id: string
  user_id: string
  actor_id: string | null
  type: NotificationType
  title: string
  body: string | null
  link: string | null
  is_read: boolean
  created_at: string
  actor?: AuthorSummary | null
}

export type ReportTargetType = 'forum_post' | 'forum_comment'
export type ReportStatus = 'open' | 'resolved' | 'dismissed'

export type ContentReport = {
  id: string
  reporter_id: string
  target_type: ReportTargetType
  target_id: string
  target_user_id: string | null
  reason: string
  status: ReportStatus
  created_at: string
  reporter?: AuthorSummary | null
  target_user?: AuthorSummary | null
  target_preview?: {
    title: string
    excerpt: string
    topic_id: string | null
    exists: boolean
  } | null
}

export type CreateReportInput = {
  target_type: ReportTargetType
  target_id: string
  target_user_id?: string | null
  reason: string
}
