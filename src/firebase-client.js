import { initializeApp, getApps } from 'firebase/app'
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth'
import { getFirestore, collection, doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore'
import { getStorage, ref, uploadBytes, deleteObject } from 'firebase/storage'
import { firebaseConfig } from './firebase-config.js'

export const BOOTSTRAP_TEACHER_EMAIL = 'airwalk9854@gmail.com'
let teacherEmails = [BOOTSTRAP_TEACHER_EMAIL]

export function setTeacherEmails(emails = []) {
  teacherEmails = [...new Set([BOOTSTRAP_TEACHER_EMAIL, ...emails.map((email) => email.trim().toLowerCase())])]
}

export const getTeacherEmails = () => [...teacherEmails]

export const isTeacherEmail = (email) => teacherEmails.includes(email?.trim().toLowerCase())

export async function isTeacherAccount(email) {
  const normalized = email?.trim().toLowerCase()
  if (normalized === BOOTSTRAP_TEACHER_EMAIL) return true
  const { db } = firebaseServices()
  const snapshot = await getDoc(doc(db, 'classroomSettings', 'teachers'))
  const emails = snapshot.exists() ? snapshot.data().emails || [] : []
  setTeacherEmails(emails)
  return isTeacherEmail(normalized)
}

let app
let auth
let db
let storage

export function firebaseServices() {
  if (!firebaseConfig) throw new Error('Firebase 설정이 없습니다. 프로젝트 루트의 .env에 웹 앱 설정값을 입력해 주세요.')
  app = getApps()[0] || initializeApp(firebaseConfig)
  auth = auth || getAuth(app)
  db = db || getFirestore(app)
  storage = storage || getStorage(app)
  return { auth, db, storage }
}

export async function getFirebaseIdToken() {
  const { auth } = firebaseServices()
  if (!auth.currentUser) throw new Error('먼저 Google 계정으로 로그인해 주세요.')
  return auth.currentUser.getIdToken()
}

export async function uploadMaterial(file) {
  const { storage } = firebaseServices()
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || 'material'
  const storagePath = `materials/${crypto.randomUUID()}_${safeName}`
  const fileRef = ref(storage, storagePath)
  await uploadBytes(fileRef, file, {
    contentType: file.type || 'application/octet-stream',
    customMetadata: { originalName: file.name },
  })
  return storagePath
}

export async function deleteMaterial(storagePath) {
  if (!storagePath) return
  const { storage } = firebaseServices()
  await deleteObject(ref(storage, storagePath))
}

export async function googleSignIn() {
  const { auth } = firebaseServices()
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  const result = await signInWithPopup(auth, provider)
  return result.user
}

export async function googleSignOut() {
  const { auth } = firebaseServices()
  await signOut(auth)
}

export { collection, doc, getDoc, onSnapshot, setDoc }


