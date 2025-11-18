const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const fs = require('fs');

const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'college_diary.sqlite');
const db = new sqlite3.Database(dbPath);

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) return reject(err);
      resolve(this);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, function (err, rows) {
      if (err) return reject(err);
      resolve(rows);
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, function (err, row) {
      if (err) return reject(err);
      resolve(row);
    });
  });
}

// User helpers
async function getUserByEmail(email) {
  return get('SELECT * FROM users WHERE email = ?', [email]);
}

// Student
async function getStudentSummary(studentId) {
  const summary = await get(
    `SELECT 
       ROUND(AVG(grade_value), 1) AS avg_grade,
       COUNT(*) AS total_grades
     FROM grades
     WHERE student_id = ?`,
    [studentId]
  );

  const avg = summary && summary.avg_grade ? summary.avg_grade : 0;

  return {
    avg_grade: avg,
    attendance: 96,
    risk_count: avg < 7 ? 2 : 1
  };
}

async function getStudentGrades(studentId) {
  return all(
    `SELECT s.name AS subject_name,
            u.name AS teacher_name,
            ROUND(AVG(g.grade_value), 1) AS avg_grade,
            (SELECT grade_value 
             FROM grades g2 
             WHERE g2.student_id = g.student_id 
               AND g2.subject_id = g.subject_id
             ORDER BY g2.created_at DESC
             LIMIT 1) AS last_grade
     FROM subjects s
     JOIN grades g ON g.subject_id = s.id
     JOIN users u ON u.id = g.teacher_id
     WHERE g.student_id = ?
     GROUP BY s.id, s.name, u.name`,
    [studentId]
  );
}

async function getStudentHomework(studentId) {
  return all(
    `SELECT h.*, s.name AS subject_name, g.name AS group_name
     FROM homework h
     JOIN subjects s ON s.id = h.subject_id
     JOIN groups g ON g.id = h.group_id
     JOIN users u ON u.group_id = g.id
     WHERE u.id = ?
     ORDER BY h.due_date ASC`,
    [studentId]
  );
}

async function getStudentScheduleToday(studentId) {
  const groupRow = await get('SELECT group_id FROM users WHERE id = ?', [studentId]);
  if (!groupRow || !groupRow.group_id) return [];
  const groupId = groupRow.group_id;
  return all(
    `SELECT subject_name AS subject,
            time_slot AS time,
            room,
            lesson_type
     FROM schedule
     WHERE group_id = ?
     ORDER BY time_slot ASC`,
    [groupId]
  );
}

// Homework
async function markHomeworkDone(homeworkId, studentId) {
  await run(
    `UPDATE homework 
     SET status = 'done'
     WHERE id = ?`,
    [homeworkId]
  );
}

// Teacher
async function getTeacherSummary(teacherId) {
  const subjectsCountRow = await get(
    `SELECT COUNT(DISTINCT subject_id) AS cnt FROM teacher_subjects WHERE teacher_id = ?`,
    [teacherId]
  );
  const groupsCountRow = await get(
    `SELECT COUNT(DISTINCT group_id) AS cnt FROM teacher_subjects WHERE teacher_id = ?`,
    [teacherId]
  );
  const gradesCountRow = await get(
    `SELECT COUNT(*) AS cnt FROM grades WHERE teacher_id = ?`,
    [teacherId]
  );
  return {
    subject_count: subjectsCountRow ? subjectsCountRow.cnt : 0,
    group_count: groupsCountRow ? groupsCountRow.cnt : 0,
    grade_count: gradesCountRow ? gradesCountRow.cnt : 0
  };
}

async function getTeacherGrades(teacherId) {
  return all(
    `SELECT g.id,
            u.name AS student_name,
            gr.name AS group_name,
            s.name AS subject_name,
            g.grade_value,
            g.created_at
     FROM grades g
     JOIN users u ON u.id = g.student_id
     JOIN groups gr ON gr.id = u.group_id
     JOIN subjects s ON s.id = g.subject_id
     WHERE g.teacher_id = ?
     ORDER BY g.created_at DESC
     LIMIT 50`,
    [teacherId]
  );
}

async function getTeacherGroups(teacherId) {
  return all(
    `SELECT DISTINCT gr.id, gr.name
     FROM teacher_subjects ts
     JOIN groups gr ON gr.id = ts.group_id
     WHERE ts.teacher_id = ?
     ORDER BY gr.name`,
    [teacherId]
  );
}

async function getTeacherSubjects(teacherId) {
  return all(
    `SELECT DISTINCT s.id, s.name
     FROM teacher_subjects ts
     JOIN subjects s ON s.id = ts.subject_id
     WHERE ts.teacher_id = ?
     ORDER BY s.name`,
    [teacherId]
  );
}

async function getStudentsForTeacher(teacherId) {
  return all(
    `SELECT DISTINCT u.id, u.name, gr.name AS group_name
     FROM users u
     JOIN groups gr ON gr.id = u.group_id
     JOIN teacher_subjects ts ON ts.group_id = gr.id
     WHERE ts.teacher_id = ?
       AND u.role = 'student'
     ORDER BY gr.name, u.name`,
    [teacherId]
  );
}

async function setGrade({ teacher_id, student_id, subject_id, grade_value }) {
  const now = new Date().toISOString();
  await run(
    `INSERT INTO grades (teacher_id, student_id, subject_id, grade_value, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [teacher_id, student_id, subject_id, grade_value, now]
  );
}

async function getTeacherHomework(teacherId) {
  return all(
    `SELECT h.*, s.name AS subject_name, g.name AS group_name
     FROM homework h
     JOIN subjects s ON s.id = h.subject_id
     JOIN groups g ON g.id = h.group_id
     WHERE h.teacher_id = ?
     ORDER BY h.due_date ASC`,
    [teacherId]
  );
}

async function createHomework({ teacher_id, subject_id, group_id, title, description, due_date }) {
  await run(
    `INSERT INTO homework (teacher_id, subject_id, group_id, title, description, due_date, status)
     VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
    [teacher_id, subject_id, group_id, title, description, due_date]
  );
}

module.exports = {
  getUserByEmail,
  getStudentSummary,
  getStudentGrades,
  getStudentHomework,
  getStudentScheduleToday,
  markHomeworkDone,
  getTeacherSummary,
  getTeacherGrades,
  getTeacherGroups,
  getTeacherSubjects,
  getStudentsForTeacher,
  setGrade,
  getTeacherHomework,
  createHomework
};
