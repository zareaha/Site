const path = require('path');
const fs = require('fs');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');

const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}
const dbPath = path.join(dataDir, 'college_diary.sqlite');

if (fs.existsSync(dbPath)) {
  fs.unlinkSync(dbPath);
}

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

async function main() {
  try {
    // Schema
    await run(`CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('student','teacher','admin')),
      group_id INTEGER,
      FOREIGN KEY(group_id) REFERENCES groups(id)
    )`);

    await run(`CREATE TABLE groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL
    )`);

    await run(`CREATE TABLE subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL
    )`);

    await run(`CREATE TABLE teacher_subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      group_id INTEGER NOT NULL,
      FOREIGN KEY(teacher_id) REFERENCES users(id),
      FOREIGN KEY(subject_id) REFERENCES subjects(id),
      FOREIGN KEY(group_id) REFERENCES groups(id)
    )`);

    await run(`CREATE TABLE grades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      grade_value INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(teacher_id) REFERENCES users(id),
      FOREIGN KEY(student_id) REFERENCES users(id),
      FOREIGN KEY(subject_id) REFERENCES subjects(id)
    )`);

    await run(`CREATE TABLE homework (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      group_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL,
      FOREIGN KEY(teacher_id) REFERENCES users(id),
      FOREIGN KEY(subject_id) REFERENCES subjects(id),
      FOREIGN KEY(group_id) REFERENCES groups(id)
    )`);

    await run(`CREATE TABLE schedule (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL,
      subject_name TEXT NOT NULL,
      time_slot TEXT NOT NULL,
      room TEXT NOT NULL,
      lesson_type TEXT NOT NULL,
      FOREIGN KEY(group_id) REFERENCES groups(id)
    )`);

    // Seed groups
    await run(`INSERT INTO groups (name) VALUES 
      ('КТ-21'),
      ('КТ-22')
    `);

    const groups = await all(`SELECT * FROM groups`);
    const kt21 = groups.find(g => g.name === 'КТ-21').id;
    const kt22 = groups.find(g => g.name === 'КТ-22').id;

    // Seed subjects
    await run(`INSERT INTO subjects (name) VALUES
      ('Програмування'),
      ('Комп''ютерні мережі'),
      ('Вища математика'),
      ('Англійська мова'),
      ('Транспортні системи')
    `);

    const subjects = await all(`SELECT * FROM subjects`);

    // Seed users
    const studentPass = await bcrypt.hash('student123', 10);
    const teacherPass = await bcrypt.hash('teacher123', 10);

    await run(
      `INSERT INTO users (name, email, password_hash, role, group_id)
       VALUES (?, ?, ?, 'student', ?)`,
      ['Студент демо', 'student@demo.local', studentPass, kt21]
    );

    await run(
      `INSERT INTO users (name, email, password_hash, role, group_id)
       VALUES (?, ?, ?, 'teacher', NULL)`,
      ['Викладач демо', 'teacher@demo.local', teacherPass]
    );

    const users = await all(`SELECT * FROM users`);
    const student = users.find(u => u.role === 'student');
    const teacher = users.find(u => u.role === 'teacher');

    // Teacher subjects relations
    const subjProg = subjects.find(s => s.name === 'Програмування').id;
    const subjNet = subjects.find(s => s.name === 'Комп''ютерні мережі').id;
    const subjMath = subjects.find(s => s.name === 'Вища математика').id;
    const subjEng = subjects.find(s => s.name === 'Англійська мова').id;
    const subjTrans = subjects.find(s => s.name === 'Транспортні системи').id;

    await run(
      `INSERT INTO teacher_subjects (teacher_id, subject_id, group_id)
       VALUES 
       (?, ?, ?),
       (?, ?, ?),
       (?, ?, ?),
       (?, ?, ?),
       (?, ?, ?)`,
      [
        teacher.id, subjProg, kt21,
        teacher.id, subjNet, kt21,
        teacher.id, subjMath, kt21,
        teacher.id, subjEng, kt21,
        teacher.id, subjTrans, kt21
      ]
    );

    // Seed grades
    const now = new Date();
    function isoDaysAgo(days) {
      const d = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
      return d.toISOString();
    }

    const gradeData = [
      [teacher.id, student.id, subjProg, 10, isoDaysAgo(1)],
      [teacher.id, student.id, subjProg, 9, isoDaysAgo(7)],
      [teacher.id, student.id, subjNet, 8, isoDaysAgo(3)],
      [teacher.id, student.id, subjMath, 7, isoDaysAgo(5)],
      [teacher.id, student.id, subjEng, 10, isoDaysAgo(2)],
      [teacher.id, student.id, subjTrans, 9, isoDaysAgo(4)]
    ];

    for (const g of gradeData) {
      await run(
        `INSERT INTO grades (teacher_id, student_id, subject_id, grade_value, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        g
      );
    }

    // Seed homework
    await run(
      `INSERT INTO homework (teacher_id, subject_id, group_id, title, description, due_date, status)
       VALUES 
       (?, ?, ?, ?, ?, ?, 'pending'),
       (?, ?, ?, ?, ?, ?, 'done'),
       (?, ?, ?, ?, ?, ?, 'pending'),
       (?, ?, ?, ?, ?, ?, 'late')`,
      [
        teacher.id, subjProg, kt21,
        'ЛР №4: Масиви та функції',
        'Реалізувати обробку масивів, передача параметрів у функції.',
        '2025-11-20',

        teacher.id, subjNet, kt21,
        'Конспект по TCP/IP',
        'Короткий конспект основної моделі та рівнів.',
        '2025-11-19',

        teacher.id, subjMath, kt21,
        'Інтеграли: варіант 3',
        'Розв''язати 10 задач згідно з варіантом.',
        '2025-11-22',

        teacher.id, subjEng, kt21,
        'Есе: My Future Profession',
        'Написати есе на 200–250 слів.',
        '2025-11-18'
      ]
    );

    // Seed schedule
    await run(
      `INSERT INTO schedule (group_id, subject_name, time_slot, room, lesson_type)
       VALUES
       (?, 'Програмування', '08:30', 'ауд. 204', 'Лабораторна'),
       (?, 'Комп''ютерні мережі', '10:15', 'ауд. 305', 'Лекція'),
       (?, 'Англійська мова', '12:10', 'ауд. 108', 'Практика')`,
      [kt21, kt21, kt21]
    );

    console.log('Базу даних ініціалізовано. Логіни для входу:');
    console.log('Студент: email = student@demo.local, пароль = student123');
    console.log('Викладач: email = teacher@demo.local, пароль = teacher123');
  } catch (err) {
    console.error('DB init error', err);
  } finally {
    db.close();
  }
}

main();
