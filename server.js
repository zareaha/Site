const express = require('express');
const path = require('path');
const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const bcrypt = require('bcryptjs');
const db = require('./src/db');

const app = express();
const PORT = process.env.PORT || 3000;

// View engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Static
app.use('/public', express.static(path.join(__dirname, 'public')));

// Body parsers
app.use(express.urlencoded({ extended: true }));

// Sessions
app.use(
  session({
    store: new SQLiteStore({
      db: 'sessions.sqlite',
      dir: path.join(__dirname, 'data')
    }),
    secret: process.env.SESSION_SECRET || 'dev_secret_change_me',
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 7 * 24 * 60 * 60 * 1000
    }
  })
);

// Ensure data dir exists
const fs = require('fs');
const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// Middleware: expose user to views
app.use((req, res, next) => {
  res.locals.currentUser = req.session.user || null;
  next();
});

function requireAuth(req, res, next) {
  if (!req.session.user) {
    return res.redirect('/login');
  }
  next();
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.session.user || req.session.user.role !== role) {
      return res.status(403).send('Access denied');
    }
    next();
  };
}

// Routes
app.get('/', (req, res) => {
  if (req.session.user) {
    return res.redirect('/dashboard');
  }
  res.redirect('/login');
});

app.get('/login', (req, res) => {
  if (req.session.user) {
    return res.redirect('/dashboard');
  }
  const error = req.query.error || null;
  res.render('login', { error });
});

app.post('/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    const user = await db.getUserByEmail(email);
    if (!user) {
      return res.redirect('/login?error=' + encodeURIComponent('Невірний логін або пароль'));
    }
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.redirect('/login?error=' + encodeURIComponent('Невірний логін або пароль'));
    }
    req.session.user = {
      id: user.id,
      name: user.name,
      role: user.role,
      group_id: user.group_id
    };
    res.redirect('/dashboard');
  } catch (err) {
    console.error('Login error', err);
    res.status(500).send('Помилка сервера');
  }
});

app.get('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/login');
  });
});

// Student + Teacher dashboard
app.get('/dashboard', requireAuth, async (req, res) => {
  try {
    const user = req.session.user;
    if (user.role === 'student') {
      const summary = await db.getStudentSummary(user.id);
      const grades = await db.getStudentGrades(user.id);
      const homework = await db.getStudentHomework(user.id);
      const schedule = await db.getStudentScheduleToday(user.id);
      return res.render('dashboard_student', {
        summary,
        grades,
        homework,
        schedule
      });
    } else if (user.role === 'teacher') {
      const teacherSummary = await db.getTeacherSummary(user.id);
      const teacherGrades = await db.getTeacherGrades(user.id);
      return res.render('dashboard_teacher', {
        summary: teacherSummary,
        grades: teacherGrades
      });
    } else {
      res.send('Роль ще не реалізована');
    }
  } catch (err) {
    console.error('Dashboard error', err);
    res.status(500).send('Помилка сервера');
  }
});

// Student views
app.get('/grades', requireAuth, async (req, res) => {
  const user = req.session.user;
  if (user.role !== 'student') {
    return res.redirect('/dashboard');
  }
  try {
    const grades = await db.getStudentGrades(user.id);
    const summary = await db.getStudentSummary(user.id);
    res.render('grades_student', { grades, summary });
  } catch (err) {
    console.error('Grades error', err);
    res.status(500).send('Помилка сервера');
  }
});

app.get('/homework', requireAuth, async (req, res) => {
  const user = req.session.user;
  if (user.role !== 'student') {
    return res.redirect('/dashboard');
  }
  try {
    const homework = await db.getStudentHomework(user.id);
    res.render('homework_student', { homework });
  } catch (err) {
    console.error('Homework error', err);
    res.status(500).send('Помилка сервера');
  }
});

app.post('/homework/:id/done', requireAuth, async (req, res) => {
  const user = req.session.user;
  if (user.role !== 'student') {
    return res.status(403).send('Access denied');
  }
  const id = req.params.id;
  try {
    await db.markHomeworkDone(id, user.id);
    res.redirect('/homework');
  } catch (err) {
    console.error('Homework done error', err);
    res.status(500).send('Помилка сервера');
  }
});

// Teacher views
app.get('/teacher/grades', requireAuth, requireRole('teacher'), async (req, res) => {
  try {
    const teacherId = req.session.user.id;
    const groups = await db.getTeacherGroups(teacherId);
    const subjects = await db.getTeacherSubjects(teacherId);
    const students = await db.getStudentsForTeacher(teacherId);
    const grades = await db.getTeacherGrades(teacherId);
    res.render('grades_teacher', {
      groups,
      subjects,
      students,
      grades
    });
  } catch (err) {
    console.error('Teacher grades error', err);
    res.status(500).send('Помилка сервера');
  }
});

app.post('/teacher/grades', requireAuth, requireRole('teacher'), async (req, res) => {
  const teacherId = req.session.user.id;
  const { student_id, subject_id, grade_value } = req.body;
  try {
    await db.setGrade({
      teacher_id: teacherId,
      student_id: parseInt(student_id, 10),
      subject_id: parseInt(subject_id, 10),
      grade_value: parseInt(grade_value, 10)
    });
    res.redirect('/teacher/grades');
  } catch (err) {
    console.error('Set grade error', err);
    res.status(500).send('Помилка сервера');
  }
});

app.get('/teacher/homework', requireAuth, requireRole('teacher'), async (req, res) => {
  try {
    const teacherId = req.session.user.id;
    const subjects = await db.getTeacherSubjects(teacherId);
    const groups = await db.getTeacherGroups(teacherId);
    const homework = await db.getTeacherHomework(teacherId);
    res.render('homework_teacher', { subjects, groups, homework });
  } catch (err) {
    console.error('Teacher homework error', err);
    res.status(500).send('Помилка сервера');
  }
});

app.post('/teacher/homework', requireAuth, requireRole('teacher'), async (req, res) => {
  const teacherId = req.session.user.id;
  const { subject_id, group_id, title, description, due_date } = req.body;
  try {
    await db.createHomework({
      teacher_id: teacherId,
      subject_id: parseInt(subject_id, 10),
      group_id: parseInt(group_id, 10),
      title,
      description,
      due_date
    });
    res.redirect('/teacher/homework');
  } catch (err) {
    console.error('Create homework error', err);
    res.status(500).send('Помилка сервера');
  }
});

// Start
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
