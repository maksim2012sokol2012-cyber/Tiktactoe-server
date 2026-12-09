const http = require('http');
const { Server } = require("socket.io");

const server = http.createServer();
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] }
});

let rooms = {};

// Таймер для удаления неактивных комнат (5 минут)
setInterval(() => {
  const now = Date.now();
  for (const roomId in rooms) {
    // Если с последней активности прошло больше 5 минут (300000 мс)
    if (now - rooms[roomId].lastActivity > 300000) {
      io.to(roomId).emit('errorMsg', 'Комната закрыта из-за неактивности.');
      delete rooms[roomId];
    }
  }
  io.emit('updateRooms', Object.values(rooms).map(r => ({ 
    id: r.id, roomName: r.roomName, isPrivate: r.isPrivate, players: r.players 
  })));
}, 60000); // Проверяем каждую минуту

function updateRoomList() {
  io.emit('updateRooms', Object.values(rooms).map(r => ({ 
    id: r.id, roomName: r.roomName, isPrivate: r.isPrivate, players: r.players 
  })));
}

io.on('connection', (socket) => {
  
  socket.on('getRooms', () => {
    updateRoomList();
  });

  socket.on('createRoom', (data) => {
    const roomId = Math.random().toString(36).substring(2, 6).toUpperCase();
    rooms[roomId] = {
      id: roomId,
      roomName: data.name,
      isPrivate: data.isPrivate,
      pass: data.pass,
      players: [socket.id],
      board: Array(9).fill(''),
      turn: 'X',
      gameOver: false,
      lastActivity: Date.now()
    };
    socket.join(roomId);
    socket.emit('roomCreated', { roomId, symbol: 'X' });
    updateRoomList();
  });

  socket.on('joinRoom', (data) => {
    const room = rooms[data.roomId];
    if (!room) return socket.emit('errorMsg', 'Комната не найдена или удалена.');
    if (room.players.length >= 2) return socket.emit('errorMsg', 'В комнате уже 2 игрока.');
    if (room.isPrivate && room.pass !== data.pass) return socket.emit('errorMsg', 'Неверный пароль!');

    room.players.push(socket.id);
    room.lastActivity = Date.now(); // Обновляем время активности
    socket.join(data.roomId);
    
    // ВАЖНО: Отправляем gameStart ВСЕМ в комнате (и создателю, и тому кто зашел)
    io.to(data.roomId).emit('gameStart', {
      board: room.board,
      turn: room.turn,
      players: room.players // Сервер говорит: [id_создателя, id_гостя]
    });
    
    updateRoomList();
  });

  socket.on('makeMove', (data) => {
    const room = rooms[data.roomId];
    if (!room || room.gameOver) return;

    // Определяем символ игрока (первый в списке - X, второй - O)
    const playerIndex = room.players.indexOf(socket.id);
    const playerSymbol = playerIndex === 0 ? 'X' : 'O';

    // Если сейчас не его ход - игнорируем
    if (room.turn !== playerSymbol) return;
    if (room.board[data.index] !== '') return;

    // Делаем ход
    room.board[data.index] = playerSymbol;
    room.lastActivity = Date.now();

    // Проверяем победу
    const winPatterns = [[0,1,2], [3,4,5], [6,7,8], [0,3,6], [1,4,7], [2,5,8], [0,4,8], [2,4,6]];
    let winner = null;
    for (let p of winPatterns) {
      if (room.board[p[0]] && room.board[p[0]] === room.board[p[1]] && room.board[p[0]] === room.board[p[2]]) {
        winner = room.board[p[0]];
        break;
      }
    }
    
    if (winner) {
      room.gameOver = true;
      io.to(data.roomId).emit('gameUpdate', { board: room.board, turn: 'end', winner });
    } else if (!room.board.includes('')) {
      room.gameOver = true;
      io.to(data.roomId).emit('gameUpdate', { board: room.board, turn: 'end', winner: 'draw' });
    } else {
      // Передаем ход другому
      room.turn = room.turn === 'X' ? 'O' : 'X';
      io.to(data.roomId).emit('gameUpdate', { board: room.board, turn: room.turn });
    }
  });

  socket.on('restartGame', (roomId) => {
    const room = rooms[roomId];
    if (room) {
      room.board = Array(9).fill('');
      room.turn = 'X';
      room.gameOver = false;
      room.lastActivity = Date.now();
      io.to(roomId).emit('gameUpdate', { board: room.board, turn: room.turn });
    }
  });

  socket.on('leaveRoom', (roomId) => {
    const room = rooms[roomId];
    if (room) {
      socket.leave(roomId);
      room.players = room.players.filter(id => id !== socket.id);
      if (room.players.length === 0) {
        delete rooms[roomId]; // Если вышли все — удаляем комнату
      } else {
        // Если вышел один, сообщаем второму
        io.to(roomId).emit('errorMsg', 'Соперник покинул игру');
        room.gameOver = true;
      }
      updateRoomList();
    }
  });

  socket.on('disconnect', () => {
    // Ищем комнату, в которой был этот игрок
    for (const roomId in rooms) {
      const room = rooms[roomId];
      if (room.players.includes(socket.id)) {
        room.players = room.players.filter(id => id !== socket.id);
        if (room.players.length === 0) {
          delete rooms[roomId];
        } else {
          io.to(roomId).emit('errorMsg', 'Соперник отключился');
          room.gameOver = true;
        }
        updateRoomList();
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Сервер запущен на порту ${PORT}`);
});

