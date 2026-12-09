const http = require('http');
const { Server } = require("socket.io");

const server = http.createServer();
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

const rooms = {};

io.on('connection', (socket) => {
  console.log('Подключился игрок:', socket.id);

  socket.on('createRoom', (data) => {
    const roomId = Math.random().toString(36).substring(2, 8).toUpperCase();
    rooms[roomId] = {
      players: [socket.id],
      board: Array(9).fill(''),
      turn: 'X',
      gameOver: false,
      roomName: data.name,
      isPrivate: data.isPrivate,
      pass: data.pass
    };
    socket.join(roomId);
    socket.emit('roomCreated', { roomId, symbol: 'X' });
    io.emit('updateRooms', Object.keys(rooms).map(id => ({ id, ...rooms[id] })));
  });

  socket.on('joinRoom', (data) => {
    const room = rooms[data.roomId];
    if (!room) return socket.emit('errorMsg', 'Комната не найдена');
    if (room.players.length >= 2) return socket.emit('errorMsg', 'Комната заполнена');
    
    if (room.isPrivate && room.pass !== data.pass) {
      return socket.emit('errorMsg', 'Неверный пароль');
    }

    room.players.push(socket.id);
    socket.join(data.roomId);
    
    io.to(data.roomId).emit('gameStart', {
      board: room.board,
      turn: room.turn,
      players: room.players
    });
    
    io.emit('updateRooms', Object.keys(rooms).map(id => ({ id, ...rooms[id] })));
  });

  socket.on('makeMove', (data) => {
    const room = rooms[data.roomId];
    if (!room || room.gameOver) return;

    const playerIndex = room.players.indexOf(socket.id);
    const playerSymbol = playerIndex === 0 ? 'X' : 'O';
    if (room.turn !== playerSymbol) return;

    if (room.board[data.index] !== '') return;

    room.board[data.index] = playerSymbol;
    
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
      io.to(roomId).emit('gameUpdate', { board: room.board, turn: room.turn });
    }
  });

  socket.on('disconnect', () => {
    console.log('Отключился:', socket.id);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Сервер запущен на порту ${PORT}`);
});